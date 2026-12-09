import Phaser from 'phaser';
import { BALANCE } from '../balance';
import {
  Battle,
  canUseSkill,
  enemySpeed,
  intentDamage,
  intentHideChance,
  knowsWeakness,
  partsForgotten,
  playerGoesFirst,
  PlayerAction,
  playRound,
  REACTION_LABEL,
  startBattle,
  throwGearDamage,
  throwGoldDamage,
} from '../logic/combat';
import { rollEvent } from '../logic/events';
import { currentRoom, EXIT_LABEL } from '../logic/floor';
import {
  describeItem,
  EquipSlot,
  Item,
  RARITY_COLOR,
  rollItemChoices,
  SKILLS,
  SLOT_LABEL,
} from '../logic/items';
import { BOSSES, Monster, monsterById, rollMonster } from '../logic/monsters';
import { makeRng, Rng } from '../logic/rng';
import {
  addFear,
  battleGold,
  canDeploy,
  canopyInfo,
  equip,
  escapeReward,
  fallParams,
  ghostSilk,
  heal,
  hiddenGold,
  maxDeployWeight,
  playerStats,
  repairCanopy,
  RunState,
  skillsOf,
  slotFor,
  totalWeight,
  unequip,
} from '../logic/run';
import { bestiaryEntry } from '../logic/save';
import { rollWeather, WEATHERS } from '../logic/weather';
import { drawRunHud } from '../hud';
import { saveMeta, state } from '../state';
import { Bar, button, COLORS, floatText, NUM_KEYS, text, W } from '../ui';

const SLOTS: EquipSlot[] = ['weapon', 'armor', 'charm1', 'charm2'];
const PART_KEYS = ['Q', 'W', 'E', 'R'];
const CX = W / 2;

export type RoomData =
  | { mode: 'content' }
  | { mode: 'exit'; exit: number }
  | { mode: 'roof' }
  | { mode: 'hidden' };

interface Fight {
  kind: 'combat' | 'elite' | 'boss' | 'hidden';
  battle: Battle;
  skills: string[];
  target: string;
  pRect: Phaser.GameObjects.Rectangle;
  eRect: Phaser.GameObjects.Rectangle;
  pBar: Bar;
  eBar: Bar;
  dyn: Phaser.GameObjects.Container;
  busy: boolean;
  lastLog: string;
  throwMenu: boolean;
  /** 공포 때문에 이번 적 행동이 안 보임 */
  intentHidden: boolean;
}

/** 층 지도에서 문·탈출구로 들어온 방: 전투, 휴식, 상점, 이벤트, 탈출구(뛰어내리기), 히든 방 */
export class RoomScene extends Phaser.Scene {
  private run!: RunState;
  private rng!: Rng;
  private layer!: Phaser.GameObjects.Container;
  private hud!: Phaser.GameObjects.Container;
  private fight: Fight | null = null;
  private data_!: RoomData;

  constructor() {
    super('Room');
  }

  create(data: RoomData) {
    this.input.keyboard?.removeAllListeners();
    this.run = state.run!;
    this.data_ = data;
    this.rng = makeRng((this.run.seed ^ (this.run.floor * 7919) ^ Date.now()) >>> 0);
    this.fight = null;
    this.hud = this.add.container();
    this.layer = this.add.container();

    if (data.mode === 'content') {
      this.enterRoom();
    } else if (data.mode === 'exit') {
      this.showEscape(false);
    } else if (data.mode === 'roof') {
      this.showEscape(true, '공포의 근원을 쓰러뜨렸다! 치료제를 손에 넣었다.');
    } else {
      this.showHidden();
    }
  }

  // ---------- 공통 ----------

  private clear() {
    this.fight?.pBar.destroy();
    this.fight?.eBar.destroy();
    this.fight = null;
    this.layer.removeAll(true);
    this.input.keyboard?.removeAllListeners();
    drawRunHud(this, this.hud, this.run);
  }

  private ui<T extends Phaser.GameObjects.GameObject>(obj: T): T {
    this.layer.add(obj);
    return obj;
  }

  private continueButton(label: string, onClick: () => void, y = 440) {
    this.ui(button(this, CX, y, 320, 50, label, onClick, { key: 'SPACE', size: 18 }));
  }

  private backToFloor() {
    this.scene.start('Floor');
  }

  private get room() {
    return currentRoom(this.run.map!);
  }

  /** 지금 방의 내용물을 처리한다 */
  private enterRoom() {
    const rm = this.room;
    switch (rm.content) {
      case 'monster':
      case 'elite':
      case 'boss': {
        const m = (rm.monsterId && monsterById(rm.monsterId)) || (rm.content === 'boss' ? BOSSES[this.run.floor] ?? BOSSES[10] : rollMonster(this.rng, this.run.floor));
        return this.startFight(rm.content === 'monster' ? 'combat' : rm.content, m);
      }
      case 'treasure':
        return this.openTreasure();
      case 'rest':
        rm.done = true;
        return this.showRest();
      case 'shop':
        rm.done = true;
        return this.showShop();
      case 'event':
        rm.done = true;
        return this.showEvent();
      default:
        return this.backToFloor();
    }
  }

  private openTreasure() {
    const r = this.run;
    const f = BALANCE.floor;
    this.room.done = true;
    if (this.rng() < f.treasureItemChance) {
      this.showItemChoice(rollItemChoices(this.rng, r.floor, 2), '보물 상자를 열었다! 하나만 챙길 수 있다.');
      return;
    }
    const g = f.treasureGoldBase + f.treasureGoldPerFloor * r.floor;
    r.gold += g;
    this.clear();
    this.ui(text(this, CX, 200, `보물 상자를 열었다! 금화 +${g}`, 24, COLORS.gold, 0.5));
    this.ui(text(this, CX, 240, `(무게 +${(g / BALANCE.loot.goldPerWeight).toFixed(1)}kg)`, 16, COLORS.dim, 0.5));
    this.continueButton('계속 탐색하기', () => this.backToFloor());
  }

  // ---------- 전투 (턴제, 부위 공격) ----------

  private startFight(kind: Fight['kind'], monster: Monster) {
    this.clear();
    const r = this.run;
    const ps = playerStats(r, state.meta);
    const skills = skillsOf(r);
    const elite = kind === 'elite' || kind === 'hidden';
    const battle = startBattle(ps, r.hp, monster, r.floor, elite, skills, this.rng);
    if (kind === 'boss') addFear(r, 2);
    else if (elite) addFear(r, 1);

    const size = kind === 'boss' ? 1.7 : elite ? 1.3 : 1;
    const pRect = this.ui(this.add.rectangle(230, 270, 56, 84, COLORS.player).setStrokeStyle(2, 0xffffff));
    const eRect = this.ui(
      this.add.rectangle(560, 270 - (size - 1) * 40, 70 * size, 84 * size, monster.color).setStrokeStyle(2, 0xffffff),
    );
    const pBar = new Bar(this, 170, 200, 120, 14, 0x4caf50);
    const eBar = new Bar(this, 500, 180 - (size - 1) * 84, 120, 14, 0xd9534f);
    const dyn = this.ui(this.add.container());
    const known = bestiaryEntry(state.meta, monster.id).parts;
    const firstUnknown = monster.parts.find((p) => !(p.id in known)) ?? monster.parts[0];
    this.fight = {
      kind,
      battle,
      skills,
      target: firstUnknown.id,
      pRect,
      eRect,
      pBar,
      eBar,
      dyn,
      busy: false,
      lastLog: kind === 'boss' ? `${monster.name}이(가) 나타났다! (공포 +2)` : `${battle.e.name}이(가) 나타났다!`,
      throwMenu: false,
      intentHidden: false,
    };
    this.rollIntentHidden();
    drawRunHud(this, this.hud, r);
    this.renderFight();
  }

  /** 공포가 높으면 적의 다음 행동이 흐려진다 (약점을 아는 적은 덜) */
  private rollIntentHidden() {
    const f = this.fight!;
    const m = f.battle.e.monster;
    const known = bestiaryEntry(state.meta, m.id).parts;
    f.intentHidden = this.rng() < intentHideChance(this.run.fear, knowsWeakness(known, m));
  }

  private renderFight() {
    const f = this.fight!;
    const b = f.battle;
    const m = b.e.monster;
    f.dyn.removeAll(true);
    this.input.keyboard?.removeAllListeners();
    const add = <T extends Phaser.GameObjects.GameObject>(o: T) => (f.dyn.add(o), o);
    f.pBar.set(b.p.hp, b.p.maxHp);
    f.eBar.set(b.e.hp, b.e.maxHp);
    const known = bestiaryEntry(state.meta, m.id).parts;

    add(text(this, 560, 70, b.e.name, 20, COLORS.text, 0.5));

    // 적의 다음 행동
    const it = b.intent;
    const dmg = intentDamage(b);
    const fearGain = knowsWeakness(known, m) ? Math.ceil(BALANCE.combat.fearAttackGain / 2) : BALANCE.combat.fearAttackGain;
    const intentStr = f.intentHidden
      ? '??? (공포로 읽을 수 없다)'
      : it === 'attack'
        ? `공격 ${dmg}`
        : it === 'fear'
          ? `공포 공격 ${dmg} · 공포 +${fearGain}`
          : '낙하산 찢기 (내구 -1)';
    const color = f.intentHidden ? '#7a5a8a' : it === 'tear' ? COLORS.bad : it === 'fear' ? '#c08ae0' : COLORS.text;
    add(text(this, 560, 96, `다음: ${intentStr}`, 16, color, 0.5));
    const tags: string[] = [];
    if (b.e.blindTurns > 0) tags.push(`눈 멂 ${b.e.blindTurns}`);
    if (b.e.slowed) tags.push('느려짐');
    if (b.e.weakened) tags.push('약해짐');
    if (tags.length) add(text(this, 560, 120, tags.join(' · '), 13, '#8fc3e8', 0.5));

    // 턴 순서
    const first = playerGoesFirst(b);
    add(
      text(this, 230, 330, `속도 ${b.p.speed} vs ${enemySpeed(b)}\n${first ? '내가 먼저' : '적이 먼저'}`, 14, first ? COLORS.good : COLORS.bad, 0.5).setAlign('center'),
    );

    // 부위 고르기 (도감에 기록된 반응 표시. 공포가 아주 높으면 떠오르지 않는다)
    const forgotten = partsForgotten(this.run.fear, knowsWeakness(known, m));
    add(text(this, 800, 120, '노릴 부위', 14, COLORS.dim, 0.5));
    m.parts.forEach((p, i) => {
      const rx = known[p.id];
      const shown = forgotten ? undefined : rx;
      const label = `${p.name}  ${shown ? REACTION_LABEL[shown] : '?'}`;
      add(
        button(this, 800, 160 + i * 48, 200, 40, label, () => {
          f.target = p.id;
          this.renderFight();
        }, { key: PART_KEYS[i], size: 14, selected: f.target === p.id, color: shown === 'weak' ? 0x4a2a1a : undefined }),
      );
    });
    if (forgotten) {
      add(text(this, 800, 160 + m.parts.length * 48, '공포로 머리가 하얘졌다\n(도감 기록이 떠오르지 않는다)', 12, '#c08ae0', 0.5).setAlign('center'));
    }

    add(text(this, CX, 384, `${b.turn}턴 · ${f.lastLog}`, 14, COLORS.dim, 0.5).setWordWrapWidth(900).setAlign('center'));

    if (f.throwMenu) {
      this.renderThrowMenu(add);
      return;
    }

    // 기술 (장비에서 나옴) + 짐 던지기
    const n = f.skills.length + 1;
    const bw = Math.min(180, (W - 40) / n - 10);
    f.skills.forEach((id, i) => {
      const sk = SKILLS[id];
      const cd = b.cooldowns[id] ?? 0;
      const usesLeft = id in b.usesLeft ? ` (${b.usesLeft[id]}회)` : '';
      const label = `${sk.name}${usesLeft}\n${cd > 0 ? `${cd}턴 뒤 사용` : sk.desc}`;
      add(
        button(this, CX + (i - (n - 1) / 2) * (bw + 10), 448, bw, 58, label, () => this.doAction({ type: 'skill', skill: id, part: f.target }), {
          key: NUM_KEYS[i],
          size: 12,
          enabled: canUseSkill(b, id),
        }),
      );
    });
    add(
      button(this, CX + (n - 1 - (n - 1) / 2) * (bw + 10), 448, bw, 58, '짐 던지기\n금화·장비로 큰 피해', () => {
        f.throwMenu = true;
        this.renderFight();
      }, { key: 'T', size: 12, color: 0x3a2f1f }),
    );
  }

  private renderThrowMenu(add: <T extends Phaser.GameObjects.GameObject>(o: T) => T) {
    const f = this.fight!;
    const r = this.run;
    const goldAmt = BALANCE.combat.throwGoldAmount;
    const opts: { label: string; enabled: boolean; act: () => void }[] = [
      {
        label: `금화 ${goldAmt}개\n피해 ${throwGoldDamage(r.floor)} · -${goldAmt / BALANCE.loot.goldPerWeight}kg`,
        enabled: r.gold >= goldAmt,
        act: () => {
          r.gold -= goldAmt;
          this.doAction({ type: 'throwGold' });
        },
      },
      ...SLOTS.filter((s) => r.equipment[s]).map((s) => {
        const it = r.equipment[s]!;
        return {
          label: `${it.name}\n피해 ${throwGearDamage(it)} · -${it.weight}kg`,
          enabled: true,
          act: () => {
            unequip(r, state.meta, s);
            f.skills = skillsOf(r);
            this.doAction({ type: 'throwGear', item: it });
          },
        };
      }),
    ];
    const n = opts.length + 1;
    const bw = Math.min(170, (W - 40) / n - 10);
    opts.forEach((o, i) =>
      add(button(this, CX + (i - (n - 1) / 2) * (bw + 10), 448, bw, 58, o.label, o.act, { key: NUM_KEYS[i], size: 12, enabled: o.enabled, color: 0x3a2f1f })),
    );
    add(
      button(this, CX + (n - 1 - (n - 1) / 2) * (bw + 10), 448, bw, 58, '취소', () => {
        f.throwMenu = false;
        this.renderFight();
      }, { key: 'ESC', size: 13 }),
    );
  }

  private doAction(action: PlayerAction) {
    const f = this.fight;
    if (!f || f.busy || f.battle.over) return;
    f.busy = true;
    f.throwMenu = false;
    const r = this.run;
    const m = f.battle.e.monster;
    const entry = bestiaryEntry(state.meta, m.id);
    const res = playRound(f.battle, action, { rng: this.rng, fear: r.fear, known: entry.parts });

    // 결과 반영: 공포, 낙하산, 도감
    addFear(r, res.fearDelta);
    r.canopyDur = Math.max(0, r.canopyDur + res.canopyDelta);
    for (const d of res.discovered) entry.parts[d.part] = d.reaction;
    if (res.discovered.length) saveMeta();

    res.logs.forEach((lg, i) => {
      this.time.delayedCall(i * 420, () => {
        if (!f.pRect.active) return;
        const me = lg.actor === 'player';
        const actor = me ? f.pRect : f.eRect;
        const target = me ? f.eRect : f.pRect;
        if (lg.damage !== undefined) {
          this.tweens.add({ targets: actor, x: actor.x + (me ? 40 : -40), duration: 90, yoyo: true });
          target.setFillStyle(0xffffff);
          this.time.delayedCall(90, () => target.active && target.setFillStyle(me ? m.color : COLORS.player));
          const tag = lg.reaction === 'weak' ? ' 약점!' : lg.reaction === 'hard' ? ' 단단함' : '';
          floatText(this, target.x, target.y - target.height / 2, `-${lg.damage}${tag}`, me ? (lg.reaction === 'weak' ? '#ff9f43' : '#ffd966') : '#ff6b6b');
        } else {
          floatText(this, actor.x, actor.y - actor.height / 2 - 10, lg.text, '#8fc3e8', 15);
        }
      });
    });
    const disc = res.discovered.map((d) => `도감 기록: ${m.parts.find((p) => p.id === d.part)?.name} = ${REACTION_LABEL[d.reaction]}`);
    const summary = [
      ...res.logs.map((l) => `${l.actor === 'player' ? '나' : '적'}: ${l.text}${l.damage !== undefined ? ` ${l.damage}` : ''}`),
      ...disc,
    ].join('  ·  ');

    this.time.delayedCall(res.logs.length * 420 + 150, () => {
      if (this.fight !== f) return;
      r.hp = Math.round(f.battle.p.hp);
      drawRunHud(this, this.hud, r);
      f.lastLog = summary;
      f.busy = false;
      this.rollIntentHidden();
      if (f.battle.over) {
        f.pBar.set(f.battle.p.hp, f.battle.p.maxHp);
        f.eBar.set(f.battle.e.hp, f.battle.e.maxHp);
        this.time.delayedCall(400, () => (f.battle.over === 'lose' ? this.scene.start('Result', { outcome: 'death' }) : this.onWin(f)));
      } else {
        this.renderFight();
      }
    });
  }

  private onWin(f: Fight) {
    const r = this.run;
    const m = f.battle.e.monster;
    const entry = bestiaryEntry(state.meta, m.id);
    entry.kills += 1;
    saveMeta();
    const loreNote = entry.kills === 3 ? `\n도감: ${m.name}의 행동 패턴과 설정이 열렸다!` : '';

    if (f.kind === 'hidden') {
      const g = hiddenGold(r.floor);
      r.gold += g;
      this.clear();
      this.ui(text(this, CX, 200, `수호자를 쓰러뜨렸다! 금화 +${g}${loreNote}`, 22, COLORS.good, 0.5).setAlign('center'));
      this.continueButton('다시 뛰어내리기', () => this.scene.start('Fall'));
      return;
    }
    const g = battleGold(r.floor, f.kind);
    r.gold += g;
    this.room.done = true;
    if (f.kind === 'boss') {
      if (r.floor >= BALANCE.floors) {
        r.reachedSummit = true;
        this.showEscape(true, `공포의 근원을 쓰러뜨렸다! 치료제를 손에 넣었다. 금화 +${g}${loreNote}`);
        return;
      }
      r.map!.bossDefeated = true;
      this.clear();
      this.ui(text(this, CX, 200, `${m.name}을(를) 쓰러뜨렸다! 금화 +${g}\n계단이 열렸다.${loreNote}`, 22, COLORS.good, 0.5).setAlign('center'));
      this.continueButton('계속 탐색하기', () => this.backToFloor());
      return;
    }
    const items = rollItemChoices(this.rng, r.floor, 3, f.kind === 'elite' ? 'rare' : undefined);
    this.showItemChoice(items, `승리! 금화 +${g}${loreNote}`);
  }

  // ---------- 장비 고르기 ----------

  private showItemChoice(items: Item[], headline: string) {
    this.clear();
    this.ui(text(this, CX, 78, headline, 20, COLORS.good, 0.5).setAlign('center'));
    this.ui(text(this, CX, 124, '하나를 챙기자. 같은 칸 장비는 버려진다. 강할수록 무겁다.', 14, COLORS.dim, 0.5));
    items.forEach((it, i) => this.itemCard(it, CX + (i - 1) * 250, 270, i, () => {
      equip(this.run, state.meta, it);
      this.backToFloor();
    }));
    this.continueButton('챙기지 않고 계속 탐색', () => this.backToFloor());
  }

  private itemCard(it: Item, x: number, y: number, i: number, onPick: () => void, price?: number) {
    const slot = slotFor(this.run, it);
    const cur = this.run.equipment[slot];
    const dw = cur ? it.weight - cur.weight : it.weight;
    const lines = [
      `${SLOT_LABEL[slot]} · 무게 ${it.weight}kg (${dw >= 0 ? '+' : ''}${dw})`,
      describeItem(it),
      cur ? `지금: ${cur.name}` : '지금: 없음',
    ];
    if (price !== undefined) lines.push(`가격 ${price}금화`);
    const enabled = price === undefined || this.run.gold >= price;
    this.ui(button(this, x, y, 230, 200, `${it.name}\n\n${lines.join('\n')}`, onPick, { key: NUM_KEYS[i], size: 13, enabled, color: RARITY_COLOR[it.rarity] }));
  }

  // ---------- 휴식 ----------

  private showRest() {
    this.clear();
    const r = this.run;
    const hp0 = r.hp;
    const dur0 = r.canopyDur;
    const fear0 = r.fear;
    heal(r, state.meta, BALANCE.rest.healRatio);
    repairCanopy(r, BALANCE.rest.canopyRepair);
    addFear(r, -BALANCE.fear.restReduce);
    drawRunHud(this, this.hud, r);
    this.ui(text(this, CX, 180, '모닥불 앞에서 잠시 쉬었다.', 24, COLORS.text, 0.5));
    this.ui(
      text(this, CX, 240, `체력 +${r.hp - hp0}   낙하산 +${r.canopyDur - dur0}   공포 -${fear0 - r.fear}`, 20, COLORS.good, 0.5),
    );
    this.continueButton('계속 탐색하기', () => this.backToFloor());
  }

  // ---------- 상점 ----------

  private shopStock: { item: Item; price: number; sold: boolean }[] = [];
  private repairBought = false;

  private showShop(fresh = true) {
    this.clear();
    const r = this.run;
    if (fresh) {
      this.shopStock = rollItemChoices(this.rng, r.floor + 1, BALANCE.shop.items).map((item) => ({
        item,
        price: BALANCE.shop.prices[item.rarity],
        sold: false,
      }));
      this.repairBought = false;
    }
    this.ui(text(this, CX, 78, '떠돌이 상인', 22, COLORS.gold, 0.5));
    this.ui(text(this, CX, 108, '금화를 쓰면 가벼워지지만, 장비를 사면 다시 무거워진다.', 14, COLORS.dim, 0.5));
    this.shopStock.forEach((s, i) => {
      const x = 150 + i * 240;
      if (s.sold) {
        this.ui(text(this, x, 260, '팔림', 18, COLORS.dim, 0.5));
        return;
      }
      this.itemCard(s.item, x, 260, i, () => {
        if (r.gold < s.price) return;
        r.gold -= s.price;
        s.sold = true;
        equip(r, state.meta, s.item);
        this.showShop(false);
      }, s.price);
    });
    const repairCost = 30 + 5 * r.floor;
    const full = r.canopyDur >= canopyInfo(r.canopy).durability;
    this.ui(
      button(this, W - 110, 260, 170, 90, `낙하산 수선 +1\n${repairCost}금화`, () => {
        r.gold -= repairCost;
        this.repairBought = true;
        repairCanopy(r, 1);
        this.showShop(false);
      }, { key: 'FOUR', size: 14, enabled: !this.repairBought && !full && r.gold >= repairCost }),
    );
    this.continueButton('계속 탐색하기', () => this.backToFloor());
  }

  // ---------- 이벤트 ----------

  private showEvent() {
    this.clear();
    const ev = rollEvent(this.rng);
    this.ui(text(this, CX, 140, ev.title, 28, COLORS.text, 0.5));
    this.ui(text(this, CX, 200, ev.body, 18, COLORS.dim, 0.5));
    const resolve = (msg: string) => {
      this.clear();
      this.ui(text(this, CX, 140, ev.title, 28, COLORS.text, 0.5));
      this.ui(text(this, CX, 230, msg, 20, COLORS.gold, 0.5));
      this.continueButton('계속 탐색하기', () => this.backToFloor());
    };
    this.ui(button(this, CX - 150, 320, 240, 56, ev.acceptLabel, () => resolve(ev.accept(this.run, state.meta, this.rng)), { key: 'ONE' }));
    this.ui(button(this, CX + 150, 320, 240, 56, '지나친다', () => resolve('그냥 지나쳤다.'), { key: 'TWO' }));
  }

  // ---------- 히든 방 (낙하 중 벽의 틈으로 들어옴) ----------

  private showHidden() {
    if (this.rng() < BALANCE.fall.hidden.fightChance) {
      this.startFight('hidden', rollMonster(this.rng, this.run.floor));
      return;
    }
    this.clear();
    const r = this.run;
    const gold = hiddenGold(r.floor);
    const silk = ghostSilk(r.floor);
    const resume = state.fallResume!;
    const maxDur = canopyInfo(r.canopy).durability;
    this.ui(text(this, CX, 86, '히든 방 — 잊힌 보물창고', 24, '#d6b8ff', 0.5));
    this.ui(text(this, CX, 120, '하나만 챙겨서 다시 뛰어내릴 수 있다.', 16, COLORS.dim, 0.5));
    const opts: { label: string; pick: () => void; enabled?: boolean }[] = [
      { label: `금괴 더미\n\n금화 +${gold}\n(무게 +${Math.floor(gold / BALANCE.loot.goldPerWeight)}kg)`, pick: () => (r.gold += gold) },
      {
        label: `낙하산 수선\n\n내구도 ${resume.durability} → ${maxDur}`,
        pick: () => (resume.durability = maxDur),
        enabled: resume.durability < maxDur,
      },
      { label: `${silk.name}\n\n장신구 · 무게 ${silk.weight}kg\n몸이 가벼워진다`, pick: () => equip(r, state.meta, silk) },
    ];
    opts.forEach((o, i) =>
      this.ui(
        button(this, CX + (i - 1) * 250, 280, 220, 180, o.label, () => {
          o.pick();
          this.scene.start('Fall');
        }, { key: NUM_KEYS[i], size: 15, enabled: o.enabled ?? true, color: 0x2a1f3a }),
      ),
    );
  }

  // ---------- 탈출구: 뛰어내릴까? ----------

  private showEscape(forced: boolean, headline?: string) {
    this.clear();
    const r = this.run;
    const exitType = this.data_.mode === 'exit' ? this.room.exits[this.data_.exit].type : 'window';
    if (headline) this.ui(text(this, CX, 74, headline, 17, COLORS.good, 0.5));
    this.ui(
      text(this, CX, 100, forced ? '옥상이다. 이제 뛰어내릴 수밖에 없다.' : `${EXIT_LABEL[exitType]}이다. 바람이 세다. 여기서 뛰어내릴까?`, 21, COLORS.text, 0.5),
    );

    if (!r.weather) r.weather = rollWeather(this.rng);
    const wx = WEATHERS[r.weather];
    this.ui(text(this, W - 40, 140, `바깥 날씨: ${wx.label}`, 19, wx.color, 1).setOrigin(1, 0));
    this.ui(text(this, W - 40, 168, wx.hint, 13, COLORS.dim).setOrigin(1, 0).setWordWrapWidth(300).setAlign('right'));

    const cn = canopyInfo(r.canopy);
    const w = totalWeight(r);
    const fp = fallParams(r.floor, w, r.canopy);
    const lines = [
      `무게 ${w}kg / 적정 ${cn.optimal}kg  (펼 수 있는 최대 ${maxDeployWeight(r.canopy)}kg)`,
      `낙하 속도 ${Math.round(fp.fallSpeed)} · 조작 ${Math.round(fp.steerFactor * 100)}% · 약 ${Math.round(fp.distance / fp.fallSpeed)}초`,
      `낙하산 내구도 ${r.canopyDur} / ${cn.durability}${r.canopyDur === 0 ? '  ← 한 번만 맞아도 추락!' : ''}`,
      r.fear >= 3 ? `공포 ${r.fear}: 낙하 중에도 앞이 어둡다` : `공포 ${r.fear}`,
      `무사히 착지하면 금화 ${escapeReward(r)} (모은 금화 + 장비 값)`,
    ];
    const over = w > cn.optimal;
    this.ui(text(this, 60, 140, '지금 뛰어내리면', 16, COLORS.dim));
    this.ui(text(this, 60, 164, lines.join('\n'), 15, w > maxDeployWeight(r.canopy) ? COLORS.bad : over ? COLORS.gold : COLORS.good));

    const deployable = canDeploy(r);
    this.ui(
      text(this, 60, 300, deployable ? '짐을 버려 가볍게 할 수 있다 (금화 50 = 1kg)' : `너무 무거워 낙하산을 펼 수 없다! ${w - maxDeployWeight(r.canopy)}kg 이상 버려야 한다.`, 14, deployable ? COLORS.dim : COLORS.bad),
    );
    const per = BALANCE.loot.goldPerWeight;
    this.ui(
      button(this, 120, 350, 130, 48, r.gold >= per ? `금화 ${per} 버리기\n-1kg` : '금화 없음', () => {
        r.gold -= per;
        this.showEscape(forced, headline);
      }, { key: 'G', size: 12, enabled: r.gold >= per }),
    );
    SLOTS.forEach((slot, i) => {
      const it = r.equipment[slot];
      this.ui(
        button(this, 270 + i * 160, 350, 150, 48, it ? `${it.name} 버리기\n-${it.weight}kg` : `${SLOT_LABEL[slot]} 없음`, () => {
          unequip(r, state.meta, slot);
          this.showEscape(forced, headline);
        }, { key: NUM_KEYS[i], size: 12, enabled: !!it }),
      );
    });

    this.ui(
      button(this, forced ? CX : CX - 170, 450, 300, 56, '낙하산 펴고 뛰어내리기', () => this.scene.start('Fall'), {
        key: 'J',
        size: 18,
        color: 0x1f3a5a,
        enabled: deployable,
      }),
    );
    if (!forced) {
      this.ui(
        button(this, CX + 170, 450, 300, 56, '돌아가서 더 오르기', () => this.backToFloor(), { key: 'ESC', size: 18, color: 0x4a2a1f }),
      );
    }
  }
}
