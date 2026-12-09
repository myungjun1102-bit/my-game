import Phaser from 'phaser';
import { BALANCE } from '../balance';
import {
  Action,
  ACTION_LABEL,
  Battle,
  canUse,
  damage,
  doubleHitChance,
  enemyStats,
  INTENT_LABEL,
  playTurn,
  startBattle,
} from '../logic/combat';
import { rollEvent } from '../logic/events';
import { describeItem, Item, rollItemChoices, Slot, SLOT_LABEL } from '../logic/items';
import { makeRng, Rng } from '../logic/rng';
import { enemyMultFor, RoomKind, ROOMS, rollDoors } from '../logic/rooms';
import {
  equip,
  escapeReward,
  canDeploy,
  fallParams,
  ghostSilk,
  maxDeployWeight,
  heal,
  hiddenGold,
  playerStats,
  RunState,
  totalWeight,
  unequip,
} from '../logic/run';
import { rollWeather, WEATHERS } from '../logic/weather';
import { state } from '../state';
import { Bar, button, COLORS, floatText, H, text, W } from '../ui';

const SLOT_KEYS: Record<Slot, string> = { weapon: 'Q', armor: 'W', charm: 'E' };

interface Fight {
  kind: RoomKind;
  battle: Battle;
  pRect: Phaser.GameObjects.Rectangle;
  eRect: Phaser.GameObjects.Rectangle;
  pBar: Bar;
  eBar: Bar;
  /** 턴마다 다시 그리는 부분 */
  dyn: Phaser.GameObjects.Container;
  busy: boolean;
  lastLog: string;
}

/** 탑 오르기: 방 고르기 → 방 진행(전투·휴식·발코니·상점·이벤트) → 다음 층 */
export class ClimbScene extends Phaser.Scene {
  private run!: RunState;
  private rng!: Rng;
  /** 지금 화면(단계)에 속한 오브젝트. 단계가 바뀌면 통째로 지운다 */
  private layer!: Phaser.GameObjects.Container;
  private hud!: Phaser.GameObjects.Container;
  private fight: Fight | null = null;

  constructor() {
    super('Climb');
  }

  /** 히든 방에서 이긴 뒤 낙하로 돌아가야 하는지 */
  private inHidden = false;

  create(data?: { hidden?: boolean }) {
    this.input.keyboard?.removeAllListeners();
    this.run = state.run!;
    this.inHidden = !!data?.hidden;
    this.rng = makeRng(this.run.seed ^ (this.run.floor * 7919) ^ (this.inHidden ? 0xbeef : 0));
    this.fight = null;
    this.hud = this.add.container();
    this.layer = this.add.container();
    if (this.inHidden) this.showHidden();
    else this.showDoors();
  }

  // ---------- 히든 방 (낙하 중 벽의 틈으로 들어옴) ----------

  private showHidden() {
    if (this.rng() < BALANCE.fall.hidden.fightChance) {
      this.startFight('elite', '히든 방 — 틈 속의 수호자');
      return;
    }
    this.clear();
    const r = this.run;
    const cx = W / 2 + 30;
    const gold = hiddenGold(r.floor);
    const silk = ghostSilk(r.floor);
    const resume = state.fallResume!;
    this.ui(text(this, cx, 96, '히든 방 — 잊힌 보물창고', 24, '#d6b8ff', 0.5));
    this.ui(text(this, cx, 130, '하나만 챙겨서 다시 뛰어내릴 수 있다.', 16, COLORS.dim, 0.5));
    const opts: { label: string; pick: () => void; enabled?: boolean }[] = [
      {
        label: `금괴 더미\n\n골드 +${gold}\n(무게 +${Math.floor(gold / BALANCE.loot.goldPerWeight)} 정도)`,
        pick: () => (r.gold += gold),
      },
      {
        label: `낙하산 수선\n\n내구도 ${resume.durability} → ${r.canopyMax}`,
        pick: () => (resume.durability = r.canopyMax),
        enabled: resume.durability < r.canopyMax,
      },
      {
        label: `${silk.name}\n\n장신구 · 무게 ${silk.weight}\n몸이 가벼워진다\n${r.equipment.charm ? `(지금: ${r.equipment.charm.name} 버림)` : ''}`,
        pick: () => equip(r, state.meta, silk),
      },
    ];
    opts.forEach((o, i) =>
      this.ui(
        button(this, 250 + i * 250, 290, 220, 190, o.label, () => {
          o.pick();
          this.resumeFall();
        }, { key: keyName(String(i + 1)), size: 15, enabled: o.enabled ?? true, color: 0x2a1f3a }),
      ),
    );
  }

  private resumeFall() {
    this.scene.start('Fall');
  }

  // ---------- 공통 ----------

  private clear() {
    this.fight?.pBar.destroy();
    this.fight?.eBar.destroy();
    this.fight = null;
    this.layer.removeAll(true);
    this.drawHud();
  }

  private ui<T extends Phaser.GameObjects.GameObject>(obj: T): T {
    this.layer.add(obj);
    return obj;
  }

  private drawHud() {
    this.hud.removeAll(true);
    const r = this.run;
    const meta = state.meta;
    const s = playerStats(r, meta);
    const add = <T extends Phaser.GameObjects.GameObject>(o: T) => (this.hud.add(o), o);

    add(this.add.rectangle(0, 0, W, 56, 0x0d0c12).setOrigin(0));
    add(text(this, 76, 16, `${r.floor}층 / ${BALANCE.floors}`, 22, COLORS.gold));
    add(text(this, 200, 8, '체력', 13, COLORS.dim));
    const hpBg = add(this.add.rectangle(200, 36, 200, 16, 0x000000).setOrigin(0, 0.5).setStrokeStyle(1, 0x555555));
    add(this.add.rectangle(201, 36, 198 * Phaser.Math.Clamp(r.hp / s.hp, 0, 1), 14, 0x4caf50).setOrigin(0, 0.5));
    add(text(this, hpBg.x + 100, 36, `${r.hp} / ${s.hp}`, 13, '#fff', 0.5));
    add(text(this, 420, 8, `공격 ${round1(s.atk)}  방어 ${round1(s.def)}  속도 ${round1(s.speed)}`, 15));
    add(text(this, 420, 30, `골드 ${r.gold}`, 15, COLORS.gold));
    const w = totalWeight(r);
    add(text(this, 540, 30, `무게 ${w}`, 15, weightColor(w)));
    add(text(this, 640, 30, `낙하산 ${r.canopyMax}`, 15, COLORS.dim));

    // 왼쪽 탑 그림 (층 표시)
    const top = 80;
    const h = (H - top - 70) / BALANCE.floors;
    for (let f = 1; f <= BALANCE.floors; f++) {
      const y = H - 70 - f * h;
      const cur = f === r.floor;
      add(
        this.add
          .rectangle(14, y, 40, h - 4, cur ? 0x6b5a2a : f < r.floor ? 0x2a2533 : 0x1a1720)
          .setOrigin(0)
          .setStrokeStyle(1, f === BALANCE.bossFloor ? 0x8a3b8a : 0x3a3346),
      );
      add(text(this, 34, y + (h - 4) / 2, String(f), 12, cur ? '#fff' : COLORS.dim, 0.5));
    }

    // 아래 장비 줄
    add(this.add.rectangle(0, H - 44, W, 44, 0x0d0c12).setOrigin(0));
    (['weapon', 'armor', 'charm'] as Slot[]).forEach((slot, i) => {
      const it = r.equipment[slot];
      const str = it ? `${it.name} (무게 ${it.weight})` : '없음';
      add(text(this, 76 + i * 290, H - 32, `${SLOT_LABEL[slot]}: ${str}`, 15, it ? COLORS.text : COLORS.dim));
    });
  }

  private continueButton(label: string, onClick: () => void, y = 440) {
    this.ui(button(this, W / 2 + 30, y, 300, 50, label, onClick, { key: 'SPACE', size: 18 }));
  }

  private nextFloor() {
    this.run.floor += 1;
    state.meta.bestFloor = Math.max(state.meta.bestFloor, this.run.floor);
    this.showDoors();
  }

  // ---------- 방 고르기 ----------

  private showDoors() {
    this.clear();
    const r = this.run;
    const doors = rollDoors(this.rng, r.floor, r.floorsSinceBalcony);
    r.floorsSinceBalcony = doors.includes('balcony') ? 0 : r.floorsSinceBalcony + 1;

    this.ui(text(this, W / 2 + 30, 100, '어느 문으로 들어갈까?', 24, COLORS.text, 0.5));
    const n = doors.length;
    const dw = 200;
    const gap = 40;
    const x0 = W / 2 + 30 - ((n - 1) * (dw + gap)) / 2;
    doors.forEach((kind, i) => {
      const info = ROOMS[kind];
      const x = x0 + i * (dw + gap);
      const door = this.ui(this.add.rectangle(x, 280, dw, 240, info.color).setStrokeStyle(3, 0xbfb59a));
      door.setInteractive({ useHandCursor: true }).on('pointerdown', () => this.enterRoom(kind));
      door.on('pointerover', () => door.setStrokeStyle(4, 0xffffff)).on('pointerout', () => door.setStrokeStyle(3, 0xbfb59a));
      this.ui(text(this, x, 200, `[${i + 1}]`, 16, COLORS.dim, 0.5));
      this.ui(text(this, x, 260, info.label, 30, '#fff', 0.5));
      this.ui(text(this, x, 330, info.hint, 15, '#f0e8d8', 0.5).setAlign('center'));
      const key = ['ONE', 'TWO', 'THREE', 'FOUR'][i];
      const handler = () => this.enterRoom(kind);
      this.input.keyboard?.once(`keydown-${key}`, handler);
      door.once('destroy', () => this.input.keyboard?.off(`keydown-${key}`, handler));
    });
  }

  private enterRoom(kind: RoomKind) {
    switch (kind) {
      case 'combat':
      case 'elite':
      case 'boss':
        return this.startFight(kind);
      case 'rest':
        return this.showRest();
      case 'balcony':
        return this.showEscape(false);
      case 'shop':
        return this.showShop();
      case 'event':
        return this.showEvent();
    }
  }

  // ---------- 전투 (턴제) ----------

  private startFight(kind: RoomKind, titleOverride?: string) {
    this.clear();
    const r = this.run;
    const ps = playerStats(r, state.meta);
    const es = enemyStats(r.floor, enemyMultFor(kind));
    const title = kind === 'boss' ? '탑의 주인' : kind === 'elite' ? '정예 적' : '적';
    this.ui(text(this, W / 2 + 30, 86, titleOverride ?? `${ROOMS[kind].label} 방 — ${title}`, 22, COLORS.text, 0.5));
    this.ui(
      text(this, W / 2 + 30, 116, `적: 체력 ${es.hp} · 공격 ${es.atk} · 방어 ${es.def}`, 14, COLORS.dim, 0.5),
    );
    const size = kind === 'boss' ? 1.6 : kind === 'elite' ? 1.3 : 1;
    const pRect = this.ui(this.add.rectangle(330, 290, 60, 80, COLORS.player).setStrokeStyle(2, 0xffffff));
    const eRect = this.ui(
      this.add.rectangle(690, 290 - (size - 1) * 40, 60 * size, 80 * size, COLORS.enemy).setStrokeStyle(2, 0xffffff),
    );
    const pBar = new Bar(this, 270, 214, 120, 14, 0x4caf50);
    const eBar = new Bar(this, 630, 214 - (size - 1) * 80, 120, 14, 0xd9534f);
    const battle = startBattle(ps, r.hp, es, this.rng);
    const dyn = this.ui(this.add.container());
    this.fight = { kind, battle, pRect, eRect, pBar, eBar, dyn, busy: false, lastLog: '무엇을 할까?' };
    this.renderFight();
  }

  /** 턴마다 바뀌는 부분 (적 예고, 기력, 버튼, 기록) */
  private renderFight() {
    const f = this.fight!;
    const b = f.battle;
    f.dyn.removeAll(true);
    const add = <T extends Phaser.GameObjects.GameObject>(o: T) => (f.dyn.add(o), o);
    f.pBar.set(b.p.hp, b.p.maxHp);
    f.eBar.set(b.e.hp, b.e.maxHp);

    // 적의 다음 행동 예고
    const it = b.intent;
    const expected = it.kind === 'guard' ? '' : ` ${damage(it.power, b.p.def)}`;
    const color = it.kind === 'heavy' ? COLORS.bad : it.kind === 'guard' ? '#8fc3e8' : COLORS.text;
    add(text(this, f.eBar.left + 60, f.eRect.y - f.eRect.height / 2 - 58, `다음: ${INTENT_LABEL[it.kind]}${expected}`, 17, color, 0.5));

    // 기력
    const c = BALANCE.combat;
    add(text(this, 330, 342, `기력 ${'●'.repeat(b.sp)}${'○'.repeat(c.maxSp - b.sp)}`, 18, COLORS.gold, 0.5));
    add(text(this, W / 2 + 30, 384, `${b.turn}턴 · ${f.lastLog}`, 16, COLORS.dim, 0.5));

    const dh = Math.round(doubleHitChance(b.p.speed) * 100);
    const actions: { a: Action; desc: string }[] = [
      { a: 'attack', desc: `기력 +1${dh > 0 ? ` · 연속 ${dh}%` : ''}` },
      { a: 'guard', desc: `받는 피해 ${Math.round((1 - c.playerGuardMult) * 100)}% 감소 · 기력 +1` },
      { a: 'skill', desc: `기력 ${c.skillCost} · 피해 ${c.skillMult}배 · 방어 무시` },
    ];
    actions.forEach(({ a, desc }, i) =>
      add(
        button(this, W / 2 + 30 + (i - 1) * 250, 450, 230, 60, `${ACTION_LABEL[a]}\n${desc}`, () => this.doAction(a), {
          key: keyName(String(i + 1)),
          size: 14,
          enabled: canUse(b, a),
        }),
      ),
    );
  }

  private doAction(a: Action) {
    const f = this.fight;
    if (!f || f.busy || f.battle.over) return;
    f.busy = true;
    const logs = playTurn(f.battle, a, this.rng);
    // 기록을 하나씩 연출
    logs.forEach((lg, i) => {
      this.time.delayedCall(i * 380, () => {
        if (!f.pRect.active) return;
        const me = lg.actor === 'player';
        const actor = me ? f.pRect : f.eRect;
        const target = me ? f.eRect : f.pRect;
        if (lg.damage !== undefined) {
          this.tweens.add({ targets: actor, x: actor.x + (me ? 40 : -40), duration: 90, yoyo: true });
          target.setFillStyle(0xffffff);
          this.time.delayedCall(90, () => target.active && target.setFillStyle(me ? COLORS.enemy : COLORS.player));
          floatText(this, target.x, target.y - target.height / 2, `-${lg.damage}`, me ? '#ffd966' : '#ff6b6b');
        } else {
          floatText(this, actor.x, actor.y - actor.height / 2, lg.text, '#8fc3e8', 16);
        }
      });
    });
    const summary = logs.map((l) => `${l.actor === 'player' ? '나' : '적'}: ${l.text}${l.damage !== undefined ? ` ${l.damage}` : ''}`).join('  →  ');
    this.time.delayedCall(logs.length * 380 + 150, () => {
      if (!this.fight || this.fight !== f) return;
      this.run.hp = Math.round(f.battle.p.hp);
      this.drawHud();
      f.lastLog = summary;
      f.busy = false;
      if (f.battle.over) {
        f.pBar.set(f.battle.p.hp, f.battle.p.maxHp);
        f.eBar.set(f.battle.e.hp, f.battle.e.maxHp);
        this.time.delayedCall(350, () => (f.battle.over === 'lose' ? this.onDeath() : this.onWin(f.kind)));
      } else {
        this.renderFight();
      }
    });
  }

  private onDeath() {
    this.scene.start('Result', { outcome: 'death' });
  }

  private onWin(kind: RoomKind) {
    const r = this.run;
    if (this.inHidden) {
      const g = hiddenGold(r.floor);
      r.gold += g;
      this.clear();
      this.ui(text(this, W / 2 + 30, 200, `수호자를 쓰러뜨렸다! 골드 +${g}`, 24, COLORS.good, 0.5));
      this.ui(text(this, W / 2 + 30, 240, '틈 밖으로 다시 뛰어내린다.', 18, COLORS.dim, 0.5));
      this.continueButton('다시 뛰어내리기', () => this.resumeFall());
      return;
    }
    const goldMult = kind === 'elite' ? BALANCE.rooms.eliteGoldMult : 1;
    const g = BALANCE.loot.goldPerFloor * r.floor * goldMult;
    r.gold += g;
    heal(r, state.meta, BALANCE.player.healPerFloor);
    if (kind === 'boss') {
      r.reachedSummit = true;
      r.gold += BALANCE.loot.summitBonus;
      this.showEscape(true, `치료제를 손에 넣었다! 골드 +${g + BALANCE.loot.summitBonus}`);
      return;
    }
    const itemFloor = r.floor + (kind === 'elite' ? BALANCE.rooms.eliteItemFloorBonus : 0);
    this.showItemChoice(rollItemChoices(this.rng, itemFloor, 3), `승리! 골드 +${g}`);
  }

  // ---------- 장비 고르기 ----------

  private showItemChoice(items: Item[], headline: string) {
    this.clear();
    this.ui(text(this, W / 2 + 30, 92, headline, 22, COLORS.good, 0.5));
    this.ui(text(this, W / 2 + 30, 124, '장비 하나를 고르자. 같은 자리 장비는 버려진다. 강할수록 무겁다.', 15, COLORS.dim, 0.5));
    items.forEach((it, i) => this.itemCard(it, 250 + i * 250, 270, String(i + 1), () => this.takeItem(it)));
    this.continueButton('챙기지 않고 다음 층으로', () => this.nextFloor());
  }

  private itemCard(it: Item, x: number, y: number, key: string, onPick: () => void, price?: number) {
    const cur = this.run.equipment[it.slot];
    const dw = cur ? it.weight - cur.weight : it.weight;
    const lines = [
      `${SLOT_LABEL[it.slot]}`,
      describeItem(it),
      `무게 ${it.weight}  (${dw >= 0 ? '+' : ''}${dw})`,
      cur ? `지금: ${cur.name}\n${describeItem(cur)}` : '지금: 없음',
    ];
    if (price !== undefined) lines.push(`가격 ${price}골드`);
    const label = `${it.name}\n\n${lines.join('\n')}`;
    const enabled = price === undefined || this.run.gold >= price;
    this.ui(button(this, x, y, 220, 210, label, onPick, { key: keyName(key), size: 14, enabled }));
  }

  private takeItem(it: Item) {
    equip(this.run, state.meta, it);
    this.nextFloor();
  }

  // ---------- 휴식 ----------

  private showRest() {
    this.clear();
    const before = this.run.hp;
    heal(this.run, state.meta, BALANCE.rooms.restHealRatio);
    this.drawHud();
    this.ui(text(this, W / 2 + 30, 200, '모닥불 앞에서 잠시 쉬었다.', 24, COLORS.text, 0.5));
    this.ui(text(this, W / 2 + 30, 250, `체력 +${this.run.hp - before}`, 22, COLORS.good, 0.5));
    this.continueButton('다음 층으로', () => this.nextFloor());
  }

  // ---------- 상점 ----------

  private shopStock: { item: Item; price: number; sold: boolean }[] = [];
  private shopHealUsed = false;

  private showShop(fresh = true) {
    this.clear();
    const cfg = BALANCE.rooms.shop;
    if (fresh) {
      this.shopStock = rollItemChoices(this.rng, this.run.floor + 1, cfg.items).map((item) => ({
        item,
        price: Math.round(item.value * cfg.priceMult),
        sold: false,
      }));
      this.shopHealUsed = false;
    }
    this.ui(text(this, W / 2 + 30, 92, '떠돌이 상인', 22, COLORS.gold, 0.5));
    this.ui(text(this, W / 2 + 30, 122, '골드를 쓰면 가벼워지지만, 장비를 사면 다시 무거워진다.', 15, COLORS.dim, 0.5));
    this.shopStock.forEach((s, i) => {
      if (s.sold) {
        this.ui(text(this, 230 + i * 220, 260, '팔림', 18, COLORS.dim, 0.5));
        return;
      }
      this.itemCard(
        s.item,
        230 + i * 220,
        260,
        String(i + 1),
        () => {
          if (this.run.gold < s.price) return;
          this.run.gold -= s.price;
          s.sold = true;
          equip(this.run, state.meta, s.item);
          this.showShop(false);
        },
        s.price,
      );
    });
    const healCost = cfg.healCostPerFloor * this.run.floor;
    this.ui(
      button(
        this,
        W - 120,
        260,
        170,
        90,
        `회복 30%\n${healCost}골드`,
        () => {
          this.run.gold -= healCost;
          this.shopHealUsed = true;
          heal(this.run, state.meta, cfg.healRatio);
          this.showShop(false);
        },
        { key: 'FOUR', size: 15, enabled: !this.shopHealUsed && this.run.gold >= healCost },
      ),
    );
    this.continueButton('나가서 다음 층으로', () => this.nextFloor());
  }

  // ---------- 이벤트 ----------

  private showEvent() {
    this.clear();
    const ev = rollEvent(this.rng);
    this.ui(text(this, W / 2 + 30, 140, ev.title, 28, COLORS.text, 0.5));
    this.ui(text(this, W / 2 + 30, 200, ev.body, 18, COLORS.dim, 0.5));
    const resolve = (msg: string) => {
      this.clear();
      this.ui(text(this, W / 2 + 30, 140, ev.title, 28, COLORS.text, 0.5));
      this.ui(text(this, W / 2 + 30, 230, msg, 20, COLORS.gold, 0.5));
      this.continueButton('다음 층으로', () => this.nextFloor());
    };
    this.ui(button(this, W / 2 - 120, 320, 240, 56, ev.acceptLabel, () => resolve(ev.accept(this.run, state.meta, this.rng)), { key: 'ONE' }));
    this.ui(button(this, W / 2 + 180, 320, 240, 56, '지나친다', () => resolve('그냥 지나쳤다.'), { key: 'TWO' }));
  }

  // ---------- 발코니 / 옥상: 계속 vs 탈출 ----------

  private showEscape(forced: boolean, headline?: string) {
    this.clear();
    const r = this.run;
    const cx = W / 2 + 30;
    if (headline) this.ui(text(this, cx, 86, headline, 20, COLORS.good, 0.5));
    this.ui(
      text(
        this,
        cx,
        116,
        forced ? '옥상이다. 이제 뛰어내릴 수밖에 없다.' : '발코니다. 바람이 세다. 여기서 뛰어내릴까?',
        22,
        COLORS.text,
        0.5,
      ),
    );

    // 바깥 날씨는 발코니에 나왔을 때 정해진다. 마음에 안 들면 한 층 더 올라가 다음 발코니를 노린다
    if (!r.weather) r.weather = rollWeather(this.rng);
    const wx = WEATHERS[r.weather];
    this.ui(text(this, W - 60, 160, `바깥 날씨: ${wx.label}`, 20, wx.color, 1).setOrigin(1, 0));
    this.ui(text(this, W - 60, 190, wx.hint, 14, COLORS.dim).setOrigin(1, 0).setWordWrapWidth(330).setAlign('right'));

    const w = totalWeight(r);
    const fp = fallParams(r.floor, w);
    const steerPct = Math.round(fp.steerFactor * 100);
    const secs = fp.distance / fp.fallSpeed;
    this.ui(text(this, 120, 160, '지금 뛰어내리면', 18, COLORS.dim));
    this.ui(
      text(
        this,
        120,
        190,
        [
          `무게 ${w}kg / 적정 ${BALANCE.fall.canopyOptimalWeight}kg  (펼 수 있는 최대 ${maxDeployWeight()}kg)`,
          `낙하 속도 ${Math.round(fp.fallSpeed)}  ·  조작 ${steerPct}%  ·  약 ${Math.round(secs)}초`,
          `낙하산 내구도 ${r.canopyMax}`,
          `무사히 착지하면 골드 ${escapeReward(r)} (모은 골드 + 장비 값)`,
        ].join('\n'),
        17,
        weightColor(w),
      ),
    );

    // 짐 버리기 (가벼워지지만 그만큼 가져갈 골드가 줄어듦)
    const deployable = canDeploy(r);
    this.ui(
      text(
        this,
        120,
        300,
        deployable
          ? '짐을 버려 가볍게 할 수 있다 (금화 50 = 1kg, 버린 만큼 보상도 줄어듦)'
          : `너무 무거워 낙하산을 펼 수 없다! ${w - maxDeployWeight()}kg 이상 버려야 한다.`,
        15,
        deployable ? COLORS.dim : COLORS.bad,
      ),
    );
    const goldKg = Math.floor(r.gold / BALANCE.loot.goldPerWeight);
    this.ui(
      button(
        this,
        180,
        350,
        150,
        50,
        goldKg > 0 ? `금화 ${BALANCE.loot.goldPerWeight} 버리기\n무게 -1` : '버릴 금화 없음',
        () => {
          r.gold -= BALANCE.loot.goldPerWeight;
          this.showEscape(forced, headline);
        },
        { key: 'G', size: 13, enabled: goldKg > 0 },
      ),
    );
    (['weapon', 'armor', 'charm'] as Slot[]).forEach((slot, i) => {
      const it = r.equipment[slot];
      this.ui(
        button(
          this,
          350 + i * 180,
          350,
          170,
          50,
          it ? `${it.name} 버리기\n무게 -${it.weight} · 값 -${it.value}` : `${SLOT_LABEL[slot]} 없음`,
          () => {
            unequip(r, state.meta, slot);
            this.showEscape(forced, headline);
          },
          { key: SLOT_KEYS[slot], size: 13, enabled: !!it },
        ),
      );
    });

    this.ui(
      button(this, forced ? cx : cx - 170, 450, 300, 56, '낙하산 펴고 뛰어내리기', () => this.scene.start('Fall'), {
        key: 'J',
        size: 18,
        color: 0x1f3a5a,
        enabled: deployable,
      }),
    );
    if (!forced) {
      this.ui(
        button(this, cx + 170, 450, 300, 56, '한 층 더 오르기', () => {
          r.weather = null;
          this.nextFloor();
        }, {
          key: 'C',
          size: 18,
          color: 0x4a2a1f,
        }),
      );
    }
  }
}

function round1(v: number) {
  return Math.round(v * 10) / 10;
}

function weightColor(w: number) {
  const opt = BALANCE.fall.canopyOptimalWeight;
  return w > maxDeployWeight() ? COLORS.bad : w > opt ? COLORS.gold : COLORS.good;
}

function keyName(k: string) {
  return ({ '1': 'ONE', '2': 'TWO', '3': 'THREE', '4': 'FOUR' } as Record<string, string>)[k] ?? k;
}
