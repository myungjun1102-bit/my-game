import Phaser from 'phaser';
import { BALANCE } from '../balance';
import {
  Battle,
  BattleCtx,
  BattleLog,
  canUseSkill,
  comboMult,
  knownWeakPart,
  beatCue,
  beatTime,
  nearestBeat,
  partOdds,
  pressAttack,
  retempo,
  skillMp,
  useAction,
  INTENT_LABEL,
  intentDamage,
  knowsWeakness,
  partsForgotten,
  PlayerAction,
  pressParry,
  REACTION_LABEL,
  StepResult,
  startBattle,
  throwDamage,
  tick,
} from '../logic/combat';
import { rollEvent } from '../logic/events';
import { currentRoom, dungeonOf, EXIT_LABEL, isFinalRoom } from '../logic/floor';
import { recipeById, recipeName, rollScroll, SKILLS } from '../logic/items';
import {
  addTo,
  Bag,
  bagValue,
  bagWeight,
  battleDrops,
  describeBag,
  MAT_IDS,
  MATERIALS,
  MatId,
  payValue,
  rareMats,
  treasureMats,
} from '../logic/materials';
import { BOSSES, Monster, monsterById, rollMonster } from '../logic/monsters';
import { makeRng, Rng } from '../logic/rng';
import {
  addFear,
  canDeploy,
  canopyInfo,
  CONSUMABLE_LABEL,
  fallParams,
  gainMaterials,
  gaugeMult,
  gearWeight,
  heal,
  maxDeployWeight,
  playerStats,
  repairCanopy,
  RunState,
  skillsOf,
  totalWeight,
} from '../logic/run';
import { bestiaryEntry } from '../logic/save';
import { rollWeather, WEATHERS } from '../logic/weather';
import { drawRunHud } from '../hud';
import { saveMeta, state } from '../state';
import { Bar, button, COLORS, floatText, NUM_KEYS, text, W } from '../ui';

const CX = W / 2;
const P_X = 230;
const E_X = 560;


export type RoomData =
  | { mode: 'content' }
  | { mode: 'exit'; exit: number }
  | { mode: 'roof' }
  | { mode: 'hidden' };

interface Fight {
  kind: 'combat' | 'elite' | 'boss' | 'hidden';
  battle: Battle;
  ctx: BattleCtx;
  skills: string[];
  pRect: Phaser.GameObjects.Rectangle;
  eRect: Phaser.GameObjects.Rectangle;
  pBar: Bar;
  eBar: Bar;
  /** 매 프레임 다시 그리는 것 (MP, 콤보, 판정 글자) */
  live: Phaser.GameObjects.Graphics;
  comboText: Phaser.GameObjects.Text;
  judgeText: Phaser.GameObjects.Text;
  intentText: Phaser.GameObjects.Text;
  statusText: Phaser.GameObjects.Text;
  logText: Phaser.GameObjects.Text;
  /** 행동 메뉴·부위 버튼 */
  menu: Phaser.GameObjects.Container;
  sub: null | 'throw' | 'item';
  menuFor: string;
  eBaseY: number;
  posed: boolean;
  pStatus: Phaser.GameObjects.Text;
  lastLogs: string[];
  ending: boolean;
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
      this.showEscape(true, '공포의 근원을 쓰러뜨렸다! 이제 살아서 돌아가야 한다.');
    } else {
      this.showHidden();
    }
  }

  // ---------- 공통 ----------

  private clear() {
    document.body.classList.remove('in-battle');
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
        return this.openTreasure(false);
      case 'vault':
      case 'locked':
        return this.openTreasure(true);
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

  /** 아직 모르는(마을에도, 이번 판에도 없는) 레시피 두루마리 하나 */
  private rollNewScroll(): string | null {
    return rollScroll(this.rng, this.run.floor, [...state.meta.recipes, ...this.run.scrolls]);
  }

  /** 이 방이 '레시피 냄새' 던전의 끝 방이면 두루마리 확정 */
  private scrollFinal(): boolean {
    const d = dungeonOf(this.run.map!, this.room);
    return !!d && d.trait === 'scroll' && isFinalRoom(this.run.map!, this.room);
  }

  /** 보물 상자 / 보물창고(던전 끝 방: 재료 두 배 + 두루마리 확률) */
  private openTreasure(vault: boolean) {
    const r = this.run;
    this.room.done = true;
    this.clear();
    const f = BALANCE.floor;
    const scrollChance = this.scrollFinal() ? 1 : vault ? f.vaultScrollChance : f.treasureScrollChance;
    const scroll = this.rng() < scrollChance ? this.rollNewScroll() : null;
    const bag = treasureMats(r.floor, this.rng);
    if (vault) addTo(bag, treasureMats(r.floor, this.rng));
    if (scroll) r.scrolls.push(scroll);
    if (vault || !scroll) gainMaterials(r, bag);
    drawRunHud(this, this.hud, r);
    const lines = [
      vault || !scroll ? `${describeBag(bag)} (+${bagWeight(bag).toFixed(1)}kg)` : '',
      scroll ? `레시피 두루마리: ${recipeName(recipeById(scroll))} (0kg, 탈출해야 등록)` : '',
    ].filter(Boolean);
    this.ui(text(this, CX, 170, vault ? '보물창고를 열었다!' : '보물 상자를 열었다!', 26, COLORS.gold, 0.5));
    this.ui(text(this, CX, 240, lines.join('\n'), 17, scroll ? '#d6b8ff' : COLORS.gold, 0.5).setAlign('center'));
    this.continueButton('계속 탐색하기', () => this.backToFloor());
  }

  // ---------- 전투 (리듬 전투, 부위 공격, 패링) ----------

  private startFight(kind: Fight['kind'], monster: Monster) {
    this.clear();
    const r = this.run;
    const ps = playerStats(r, state.meta);
    const skills = skillsOf(r);
    const elite = kind === 'elite' || kind === 'hidden';
    if (kind === 'boss') addFear(r, 2);
    else if (elite) addFear(r, 1);
    const ctx: BattleCtx = {
      rng: this.rng,
      fear: r.fear,
      known: bestiaryEntry(state.meta, monster.id).parts,
      gaugeMult: gaugeMult(totalWeight(r)),
      clash: state.meta.clash !== false,
    };
    const battle = startBattle(ps, r.hp, monster, r.floor, elite, skills, ctx);

    const size = kind === 'boss' ? 1.6 : elite ? 1.25 : 1;
    const pRect = this.ui(this.add.rectangle(P_X, 260, 56, 84, COLORS.player).setStrokeStyle(2, 0xffffff));
    const eh = 84 * size;
    const eRect = this.ui(this.add.rectangle(E_X, 302 - eh / 2, 70 * size, eh, monster.color).setStrokeStyle(2, 0xffffff));
    const pBar = new Bar(this, P_X - 60, 196, 120, 14, 0x4caf50);
    const eBar = new Bar(this, E_X - 60, 302 - eh - 14, 120, 14, 0xd9534f);
    const live = this.ui(this.add.graphics());
    const intentText = this.ui(text(this, E_X, 302 - eh - 40, '', 15, COLORS.text, 0.5));
    const statusText = this.ui(text(this, E_X, 334, '', 12, '#8fc3e8', 0.5));
    const logText = this.ui(text(this, 20, 64, '', 12, COLORS.dim).setWordWrapWidth(420));
    this.ui(text(this, E_X, 74, `${battle.e.name}${battle.e.smart ? ' · 영리함' : ''}`, 19, COLORS.text, 0.5));
    const menu = this.ui(this.add.container());
    this.fight = {
      kind,
      battle,
      ctx,
      skills,
      pRect,
      eRect,
      pBar,
      eBar,
      live,
      comboText: this.ui(text(this, P_X, 350, '', 14, '#ffd966', 0.5).setStroke('#000', 3)),
      judgeText: this.ui(text(this, (P_X + E_X) / 2, 250, '', 18, '#fff', 0.5).setStroke('#000', 4)),
      intentText,
      statusText,
      logText,
      menu,
      sub: null,
      menuFor: '',
      eBaseY: 302 - eh / 2,
      posed: false,
      pStatus: this.ui(text(this, P_X, 326, '', 12, '#8fc3e8', 0.5)),
      lastLogs: [kind === 'boss' ? `${monster.name}이(가) 나타났다! (공포 +2)` : `${battle.e.name}이(가) 나타났다!${elite ? ' (공포 +1)' : ''}`],
      ending: false,
    };
    this.input.keyboard?.on('keydown-SPACE', () => this.parry());
    // 모바일 터치 버튼(F·J)은 전투 중에만 보인다 (public/touch-controls.js)
    document.body.classList.add('in-battle');
    this.events.once('shutdown', () => document.body.classList.remove('in-battle'));
    // 반격·공격: J / F / → (모바일 F·J 버튼). 누르고 있어도 한 번만
    this.input.keyboard?.on('keydown', (e: KeyboardEvent) => {
      if (e.repeat) return;
      if (['KeyJ', 'KeyF', 'ArrowRight'].includes(e.code)) this.attack();
    });
    drawRunHud(this, this.hud, r);
    this.renderMenu();
  }

  update(_t: number, deltaMs: number) {
    const f = this.fight;
    if (!f || f.ending) return;
    const dt = Math.min(0.05, deltaMs / 1000);
    f.ctx.fear = this.run.fear;
    const res = tick(f.battle, dt, f.ctx);
    this.applyStep(res);
    this.drawLive();
    const key = this.menuKey();
    if (key !== f.menuFor) this.renderMenu();
  }

  private attack() {
    const f = this.fight;
    if (!f || f.ending) return;
    this.applyStep(pressAttack(f.battle, f.ctx));
  }

  private parry() {
    const f = this.fight;
    if (!f || f.ending) return;
    this.applyStep(pressParry(f.battle, f.ctx));
  }

  /** 전투 결과를 판 상태에 반영하고 화면에 띄운다 */
  private applyStep(res: StepResult) {
    const f = this.fight!;
    const r = this.run;
    const b = f.battle;
    const m = b.e.monster;
    if (res.fearDelta) addFear(r, res.fearDelta);
    if (res.canopyDelta) {
      r.canopyDur = Math.max(0, r.canopyDur + res.canopyDelta);
      if (f.kind === 'hidden' && state.fallResume) state.fallResume.durability = Math.max(0, state.fallResume.durability + res.canopyDelta);
    }
    if (res.discovered.length) {
      const entry = bestiaryEntry(state.meta, m.id);
      for (const d of res.discovered) entry.parts[d.part] = d.reaction;
      saveMeta();
    }
    for (const u of res.used) {
      if (u.mat) r.materials[u.mat] = Math.max(0, (r.materials[u.mat] ?? 0) - 1);
      if (u.item) r.consumables[u.item] = Math.max(0, r.consumables[u.item] - 1);
    }
    if (res.used.some((u) => u.mat)) {
      // 던진 만큼 가벼워진다 → 박자가 빨라질 수 있다
      f.ctx.gaugeMult = gaugeMult(totalWeight(r));
      retempo(b, f.ctx.gaugeMult);
    }
    for (const lg of res.logs) this.showLog(lg);
    for (const d of res.discovered) {
      this.pushLog(`도감 기록: ${m.parts.find((p) => p.id === d.part)?.name} = ${REACTION_LABEL[d.reaction]}`);
    }
    if (res.logs.length || res.fearDelta || res.canopyDelta) {
      r.hp = Math.round(b.p.hp);
      drawRunHud(this, this.hud, r);
    }
    f.pBar.set(b.p.hp, b.p.maxHp);
    f.eBar.set(b.e.hp, b.e.maxHp);
    if (b.over && !f.ending) {
      f.ending = true;
      document.body.classList.remove('in-battle');
      r.hp = Math.round(b.p.hp);
      this.renderMenu();
      this.time.delayedCall(700, () => (b.over === 'lose' ? this.scene.start('Result', { outcome: 'death' }) : this.onWin(f)));
    }
  }

  private pushLog(s: string) {
    const f = this.fight!;
    f.lastLogs.push(s);
    if (f.lastLogs.length > 3) f.lastLogs.shift();
    f.logText.setText(f.lastLogs.join('\n'));
  }

  private showLog(lg: BattleLog) {
    const f = this.fight!;
    const me = lg.actor === 'player';
    const actor = me ? f.pRect : f.eRect;
    const target = me ? f.eRect : f.pRect;
    if (lg.judge) {
      // 박자 판정: 판정 칸 옆에 크게
      const J: Record<string, [string, string]> = {
        perfect: ['반격 퍼펙트!', '#ffe08a'],
        good: ['반격', '#cfe6ff'],
        off: ['엇박! (콤보 끊김 · 1초 못 침)', '#9a90a8'],
        clash: ['합!', '#ffffff'],
        poke: ['툭 (빈틈이 아니다)', '#9a90a8'],
        miss: [lg.text === '박자를 놓쳤다' ? '놓침' : '빈틈', '#ff6b6b'],
      };
      const [jt, jc] = J[lg.judge];
      f.judgeText.setText(jt).setColor(jc).setAlpha(1).setScale(1.25);
      this.tweens.killTweensOf(f.judgeText);
      this.tweens.add({ targets: f.judgeText, scale: 1, alpha: 0, delay: 250, duration: 300 });
      if (lg.judge === 'miss') return;
    }
    if (lg.kind === 'beat' && lg.text === '리듬이 끊겼다') {
      f.judgeText.setText('리듬 끊김').setColor('#ff6b6b').setAlpha(1).setScale(1.1);
      this.tweens.killTweensOf(f.judgeText);
      this.tweens.add({ targets: f.judgeText, scale: 1, alpha: 0, delay: 500, duration: 300 });
      return;
    }
    if (lg.kind === 'clash') {
      // 합: 서로 튕겨 나간다
      this.cameras.main.shake(90, 0.006);
      const sx = (f.pRect.x + f.eRect.x) / 2;
      const spark = this.ui(this.add.star(sx, f.pRect.y - 10, 6, 6, 22, 0xffffff));
      this.tweens.add({ targets: spark, scale: 2, alpha: 0, duration: 260, onComplete: () => spark.destroy() });
      this.tweens.add({ targets: f.pRect, x: P_X - 30, duration: 90, yoyo: true });
      this.pushLog('합! 서로 튕겨 냈다');
      return;
    }
    if (lg.kind === 'opening') {
      // 공격 묶음이 끝났다: 몬스터 빈틈 → 같은 박자로 반격
      floatText(this, f.eRect.x, f.eRect.y - f.eRect.height / 2 - 30, lg.text, '#7fd18b', 18);
      return;
    }
    if (lg.kind === 'parry') {
      this.cameras.main.flash(120, 255, 230, 150);
      floatText(this, f.pRect.x, f.pRect.y - 70, '패링!', '#ffe08a', 26);
    } else if (lg.kind === 'miss') {
      // 빗나간 패링: 잠깐 굳는다 (연타하면 계속 굳음)
      floatText(this, f.pRect.x, f.pRect.y - 60, '빈틈!', '#ff6b6b', 16);
      f.pRect.setFillStyle(0x3a4a5a);
      this.time.delayedCall(BALANCE.combat.missFreeze * 1000, () => f.pRect.active && f.pRect.setFillStyle(COLORS.player));
      return;
    } else if (lg.kind === 'enemyParry') {
      floatText(this, f.eRect.x, f.eRect.y - f.eRect.height / 2 - 20, '막았다!', '#ff9f43', 22);
    }
    if (lg.damage !== undefined) {
      const hitTarget = lg.kind === 'enemyParry' ? f.pRect : target;
      const hitter = lg.kind === 'enemyParry' ? f.eRect : actor;
      const dir = hitter === f.pRect ? 40 : -40;
      this.tweens.add({ targets: hitter, x: hitter.x + dir, duration: 80, yoyo: true });
      hitTarget.setFillStyle(0xffffff);
      this.time.delayedCall(90, () => hitTarget.active && hitTarget.setFillStyle(hitTarget === f.pRect ? COLORS.player : f.battle.e.monster.color));
      const tag = lg.reaction === 'weak' ? ' 약점!' : lg.reaction === 'hard' ? ' 단단함' : '';
      const toEnemy = hitTarget === f.eRect;
      floatText(this, hitTarget.x, hitTarget.y - hitTarget.height / 2, `-${lg.damage}${tag}`, toEnemy ? (lg.reaction === 'weak' ? '#ff9f43' : '#ffd966') : '#ff6b6b');
    } else {
      floatText(this, actor.x, actor.y - actor.height / 2 - 10, lg.text, '#8fc3e8', 14);
    }
    if (lg.kind === 'beat') return; // 박자 공격은 기록에 안 쌓는다 (너무 많음)
    this.pushLog(`${me ? '나' : '적'}: ${lg.text}${lg.damage !== undefined ? ` ${lg.damage}` : ''}`);
  }

  /** MP·콤보·적 의도 (매 프레임) */
  private drawLive() {
    const f = this.fight!;
    const b = f.battle;
    const g = f.live;
    const c = BALANCE.combat;
    g.clear();
    const rc = BALANCE.rhythm;
    const frozen = b.freezeT > 0;
    f.comboText.setText(b.combo >= 2 ? `콤보 ${b.combo} (×${comboMult(b.combo).toFixed(2)})` : '');
    // MP
    g.fillStyle(0x000000).fillRect(P_X - 60, 312, 120, 10);
    g.lineStyle(1, 0x555555).strokeRect(P_X - 60, 312, 120, 10);
    g.fillStyle(0x6fa8dc).fillRect(P_X - 59, 313, 118 * Phaser.Math.Clamp(b.mp / rc.mpMax, 0, 1), 8);
    const locked = b.recoverT > BALANCE.rhythm.recover;
    f.pStatus.setText(`MP ${Math.floor(b.mp)}${frozen ? ' · 빈틈 (공격 불가)' : locked ? ` · 손이 엉켰다 ${b.recoverT.toFixed(1)}초` : b.momentumT > 0 ? ` · 기세 ${b.momentumT.toFixed(1)}초` : ''}`);
    // 적 게이지는 보이지 않는다. 공격은 몬스터의 준비 모션을 보고 읽는다
    this.poseEnemy();

    // 적 의도 / 공격 예고
    const known = f.ctx.known;
    const m = b.e.monster;
    const atk = b.attack;
    if (atk) {
      const label = !atk.heavy ? '' : atk.hidden ? '???' : `${INTENT_LABEL[atk.intent]}${atk.intent === 'tear' ? '' : ` ${intentDamage(b, atk.intent)}`}`;
      f.intentText.setText(label).setColor(atk.hidden ? '#b08ad0' : atk.intent === 'tear' ? COLORS.bad : '#ffb070');
    } else {
      const fearGain = knowsWeakness(known, m) ? Math.ceil(c.fearAttackGain / 2) : c.fearAttackGain;
      const it = b.intent;
      const s = b.intentHidden
        ? '다음: ??? (공포로 읽을 수 없다)'
        : it === 'attack'
          ? `다음: 공격 ${intentDamage(b)}`
          : it === 'fear'
            ? `다음: 공포 공격 ${intentDamage(b)} · 공포 +${fearGain}`
            : '다음: 낙하산 찢기 (내구 -1)';
      f.intentText.setText(s).setColor(b.intentHidden ? '#7a5a8a' : it === 'tear' ? COLORS.bad : it === 'fear' ? '#c08ae0' : COLORS.text);
    }
    const tags: string[] = [];
    if (b.e.blindHits > 0) tags.push('눈 멂');
    if (b.e.slowed) tags.push('느려짐');
    if (b.e.weakened) tags.push('약해짐');
    if (b.smoke) tags.push('연막 중');
    if (b.phase === 'open') tags.push(`빈틈! (${b.openBeats.filter((k) => beatTime(b, k) > b.time - 0.15).length}박자)`);
    f.statusText.setText(tags.join(' · '));
  }

  /**
   * 몬스터 모션 = 박자 (소리·표시 대신).
   * - 평소: 박자마다 몸을 들썩인다 (공포가 높으면 작아짐).
   * - 공격: 준비 동작(몬스터마다 다른 모션, 강타는 크게) → 맞기 직전(lungeTime) 덤벼든다 → 그 순간 패링.
   * - 빈틈: 휘청이며 고개를 숙이고, 박자마다 크게 꺾인다 → 그 박자에 반격.
   */
  private poseEnemy() {
    const f = this.fight!;
    const b = f.battle;
    const e = f.eRect;
    const h = e.height;
    const atk = b.attack;
    // 박자 들썩임: 박자 순간에 아래로 꺾였다가 돌아온다
    const { k } = nearestBeat(b);
    const since = b.time - beatTime(b, k);
    const pulse = since >= 0 ? Math.exp(-since / 0.09) : 0;
    const cue = beatCue(this.run.fear);
    const open = b.phase === 'open';
    let x = E_X;
    let y = f.eBaseY;
    let sx = 1;
    let sy = 1;
    let ang = 0;
    if (open) {
      // 휘청: 기울고 낮아진 채, 박자마다 크게 꺾임
      ang = -10;
      y += h * 0.06;
      sy = 1 - 0.14 * pulse * cue;
      sx = 1 + 0.08 * pulse * cue;
      y += h * 0.07 * pulse * cue;
      e.setFillStyle(b.e.monster.color, 0.75);
    } else {
      e.setFillStyle(b.e.monster.color, 1);
      sy = 1 - 0.07 * pulse * cue;
      y += h * 0.035 * pulse * cue;
    }
    if (atk) {
      const lungeT = BALANCE.combat.lungeTime;
      const amp = atk.heavy ? 1 : 0.55;
      const chargeLen = Math.max(0.01, atk.total - lungeT);
      const charge = amp * Phaser.Math.Easing.Sine.Out(Phaser.Math.Clamp(1 - (atk.t - lungeT) / chargeLen, 0, 1));
      const lunge = Phaser.Math.Easing.Quadratic.In(Phaser.Math.Clamp(1 - atk.t / lungeT, 0, 1));
      const shake = atk.heavy ? Math.sin(b.time * 70) * 2 * charge : 0;
      switch (b.e.monster.motion) {
        case 'crouch': // 움츠렸다가 튀어나온다
          sx = 1 + 0.22 * charge;
          sy = 1 - 0.32 * charge;
          y = f.eBaseY + h * 0.16 * charge;
          x += 28 * charge + shake;
          break;
        case 'raise': // 몸을 치켜들었다가 내리친다
          sy = 1 + 0.25 * charge;
          y = f.eBaseY - h * 0.12 * charge;
          x += 14 * charge + shake;
          break;
        case 'lean': // 뒤로 젖혔다가 덮친다
          ang = 14 * charge;
          x += 42 * charge + shake;
          break;
      }
      x += (P_X + (atk.heavy ? 95 : 140) - x) * lunge;
      sx += (1 - sx) * lunge;
      sy += (1 - sy) * lunge;
      ang *= 1 - lunge;
    }
    e.setPosition(x, y).setScale(sx, sy).setAngle(ang);
  }

  private menuKey(): string {
    const f = this.fight!;
    const b = f.battle;
    const r = this.run;
    return JSON.stringify([f.ctx.clash, f.sub, b.revealed, f.ending, f.skills.map((id) => canUseSkill(b, id)), b.usesLeft, r.materials, r.consumables, r.fear >= BALANCE.fear.forgetPartsAt, Object.keys(b.seen).length]);
  }

  /** 부위 정보 + 스킬·행동 메뉴 (누르면 바로 나간다, 시간은 멈추지 않는다) */
  private renderMenu() {
    const f = this.fight!;
    const b = f.battle;
    const m = b.e.monster;
    const r = this.run;
    f.menuFor = this.menuKey();
    f.menu.removeAll(true);
    const add = <T extends Phaser.GameObjects.GameObject>(o: T) => (f.menu.add(o), o);
    if (f.ending) return;

    // 부위: 평소엔 '?'. 도감 보기를 쓰면 기록된 반응이 보인다. 자동 공격이 어디를 노릴지 확률로 보여 준다
    const known = { ...f.ctx.known, ...b.seen };
    const forgotten = partsForgotten(r.fear, knowsWeakness(f.ctx.known, m));
    const odds = partOdds(b, f.ctx);
    add(text(this, 830, 110, '공격이 노리는 곳', 13, COLORS.dim, 0.5));
    m.parts.forEach((p, i) => {
      const shown = b.revealed ? known[p.id] : undefined;
      const y = 140 + i * 34;
      add(this.add.rectangle(830, y, 190, 30, shown === 'weak' ? 0x4a2a1a : COLORS.panel).setStrokeStyle(1, COLORS.panelLine));
      add(text(this, 745, y, `${p.name}  ${shown ? REACTION_LABEL[shown] : '?'}`, 13, COLORS.text, 0).setOrigin(0, 0.5));
      add(text(this, 915, y, `${Math.round(odds[p.id] * 100)}%`, 13, odds[p.id] > 0.5 ? '#ffd966' : COLORS.dim, 1).setOrigin(1, 0.5));
    });
    const weak = knownWeakPart(b, f.ctx);
    const note = forgotten && !b.revealed
      ? '공포로 머리가 하얘졌다\n(도감 보기로 떠올릴 수 있다)'
      : b.revealed
        ? weak ? '도감을 펼쳤다: 약점을 더 잘 노린다' : '도감을 펼쳤다 (약점 기록 없음)'
        : weak ? '도감에 약점이 있다: 약점을 노린다' : '약점을 모른다: 아무 데나 친다';
    add(text(this, 830, 140 + m.parts.length * 34, note, 11, forgotten && !b.revealed ? '#c08ae0' : COLORS.dim, 0.5).setAlign('center'));
    if (b.e.smart) add(text(this, 830, 166 + m.parts.length * 34, `영리한 적: 같은 부위 ${BALANCE.combat.enemyParryStreak}연타는 막는다`, 11, '#ff9f43', 0.5));

    add(text(this, CX, 416, '몬스터가 덤벼드는 순간 [Space] 패링 → 빈틈에 몬스터 박자대로 [J / F] 반격  ·  스킬은 MP로 아무 때나', 13, COLORS.dim, 0.5));
    if (f.sub === 'throw') return this.renderThrow(add);
    if (f.sub === 'item') return this.renderItems(add);

    type Opt = { label: string; key: string; act: () => void; enabled?: boolean; color?: number; selected?: boolean };
    const opts: Opt[] = f.skills.map((id, i) => {
      const sk = SKILLS[id];
      const uses = id in b.usesLeft ? ` (${b.usesLeft[id]}회)` : '';
      return {
        label: `${sk.name}${uses} · MP ${skillMp(id)}\n${sk.desc}`,
        key: NUM_KEYS[i],
        enabled: canUseSkill(b, id),
        act: () => this.act({ type: 'skill', skill: id }),
      };
    });
    opts.push({ label: '도감 보기\n부위 반응 확인', key: 'B', enabled: !b.revealed, color: 0x2a3a4a, act: () => this.act({ type: 'look' }) });
    const hasMats = MAT_IDS.some((id) => (r.materials[id] ?? 0) > 0);
    opts.push({ label: '재료 던지기\n가벼워짐·큰 피해', key: 'T', enabled: hasMats, color: 0x3a2f1f, act: () => ((f.sub = 'throw'), this.renderMenu()) });
    const hasItems = r.consumables.potion + r.consumables.tonic > 0;
    opts.push({ label: `합 ${f.ctx.clash ? '켜짐' : '꺼짐'}\n같은 순간 치면 서로 무효`, key: 'H', color: f.ctx.clash ? 0x3a3a2a : COLORS.panel, act: () => this.toggleClash() });
    opts.push({ label: '소모품', key: 'C', enabled: hasItems, color: 0x2a3a2a, act: () => ((f.sub = 'item'), this.renderMenu()) });
    this.menuRow(add, opts);
  }

  private menuRow(
    add: <T extends Phaser.GameObjects.GameObject>(o: T) => T,
    opts: { label: string; key: string; act: () => void; enabled?: boolean; color?: number; selected?: boolean }[],
  ) {
    const n = opts.length;
    const bw = Math.min(170, (W - 40) / n - 8);
    opts.forEach((o, i) =>
      add(
        button(this, CX + (i - (n - 1) / 2) * (bw + 8), 456, bw, 54, o.label, o.act, {
          key: o.key,
          size: 12,
          enabled: o.enabled ?? true,
          color: o.color,
          selected: o.selected,
        }),
      ),
    );
  }

  private renderThrow(add: <T extends Phaser.GameObjects.GameObject>(o: T) => T) {
    const f = this.fight!;
    const r = this.run;
    const have = MAT_IDS.filter((id) => (r.materials[id] ?? 0) > 0)
      .sort((a, b) => MATERIALS[b].value - MATERIALS[a].value)
      .slice(0, 5);
    const opts: { label: string; key: string; act: () => void; color?: number }[] = have.map((id: MatId, i) => ({
      label: `${MATERIALS[id].name} ×${r.materials[id]}\n피해 ${throwDamage(id, r.floor)} · -${MATERIALS[id].weight}kg`,
      key: NUM_KEYS[i],
      color: 0x3a2f1f,
      act: () => this.act({ type: 'throw', mat: id }),
    }));
    opts.push({ label: '닫기', key: 'ESC', act: () => ((f.sub = null), this.renderMenu()) });
    this.menuRow(add, opts);
  }

  private renderItems(add: <T extends Phaser.GameObjects.GameObject>(o: T) => T) {
    const f = this.fight!;
    const r = this.run;
    this.menuRow(add, [
      { label: `${CONSUMABLE_LABEL.potion} ×${r.consumables.potion}\n체력 ${Math.round(BALANCE.shop.potion.heal * 100)}% 회복`, key: 'ONE', enabled: r.consumables.potion > 0, act: () => this.act({ type: 'item', id: 'potion' }) },
      { label: `${CONSUMABLE_LABEL.tonic} ×${r.consumables.tonic}\n공포 -${BALANCE.shop.tonic.fear}`, key: 'TWO', enabled: r.consumables.tonic > 0, act: () => this.act({ type: 'item', id: 'tonic' }) },
      { label: '닫기', key: 'ESC', act: () => ((f.sub = null), this.renderMenu()) },
    ]);
  }

  /** 합 켜기/끄기 (해 보고 지루하면 끈다). 저장된다 */
  private toggleClash() {
    const f = this.fight;
    if (!f) return;
    state.meta.clash = !(state.meta.clash !== false);
    f.ctx.clash = state.meta.clash;
    saveMeta();
    this.renderMenu();
  }

  /** 스킬·도감·던지기·소모품: 바로 나간다 */
  private act(action: PlayerAction) {
    const f = this.fight;
    if (!f || f.ending) return;
    this.applyStep(useAction(f.battle, action, f.ctx));
    f.sub = null;
    this.renderMenu();
  }

  private onWin(f: Fight) {
    const r = this.run;
    const m = f.battle.e.monster;
    const entry = bestiaryEntry(state.meta, m.id);
    entry.kills += 1;
    saveMeta();
    const loreNote = entry.kills === 3 ? `\n도감: ${m.name}의 행동 패턴과 설정이 열렸다!` : '';

    // 재료: 쓰러뜨린 부위에 따라 다르다
    const killPart = m.parts.find((p) => p.id === f.battle.killPart);
    const bag: Bag = battleDrops(killPart?.drop ?? m.baseDrop, m.baseDrop, r.floor, f.kind, this.rng);
    const dg = f.kind === 'hidden' ? null : dungeonOf(r.map!, this.room);
    if (dg?.trait === 'rich') addTo(bag, { [killPart?.drop ?? m.baseDrop]: BALANCE.loot.richBonus });
    gainMaterials(r, bag);
    const howNote = killPart ? `${killPart.name}을(를) 노려 쓰러뜨렸다` : '쓰러뜨렸다';
    // 레시피 두루마리: 보스는 반드시, 정예는 확률
    const elite = f.kind === 'elite' || f.kind === 'hidden';
    const sure = f.kind === 'boss' || (f.kind !== 'hidden' && this.scrollFinal());
    const scroll = sure || (elite && this.rng() < BALANCE.loot.eliteScrollChance) ? this.rollNewScroll() : null;
    if (scroll) r.scrolls.push(scroll);
    const lootLines = [
      `재료: ${describeBag(bag)} (+${bagWeight(bag).toFixed(1)}kg)`,
      scroll ? `레시피 두루마리: ${recipeName(recipeById(scroll))} (탈출해야 등록)` : '',
    ].filter(Boolean);

    this.clear();
    if (f.kind === 'hidden') {
      this.ui(text(this, CX, 170, `수호자를 ${howNote}!${loreNote}`, 22, COLORS.good, 0.5).setAlign('center'));
      this.ui(text(this, CX, 250, lootLines.join('\n'), 16, COLORS.gold, 0.5).setAlign('center'));
      this.continueButton('다시 뛰어내리기', () => this.scene.start('Fall'));
      return;
    }
    this.room.done = true;
    if (f.kind === 'boss') {
      if (r.floor >= BALANCE.floors) {
        r.reachedSummit = true;
        this.showEscape(true, `공포의 근원을 쓰러뜨렸다! ${lootLines.join(' · ')}${loreNote}`);
        return;
      }
      r.map!.bossDefeated = true;
    }
    const head = f.kind === 'boss' ? `${m.name}을(를) ${howNote}! 계단이 열렸다.` : `승리! ${m.name}을(를) ${howNote}.`;
    this.ui(text(this, CX, 170, `${head}${loreNote}`, 22, COLORS.good, 0.5).setAlign('center'));
    this.ui(text(this, CX, 250, lootLines.join('\n'), 16, COLORS.gold, 0.5).setAlign('center'));
    this.ui(text(this, CX, 320, '부위마다 떨어지는 재료가 다르다.', 13, COLORS.dim, 0.5));
    this.continueButton('계속 탐색하기', () => this.backToFloor());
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

  // ---------- 상점 (재료로 소모품만) ----------

  private showShop() {
    this.clear();
    const r = this.run;
    const sh = BALANCE.shop;
    const price = (p: { base: number; perFloor: number }) => Math.round(p.base + p.perFloor * r.floor);
    this.ui(text(this, CX, 84, '떠돌이 상인', 22, COLORS.gold, 0.5));
    this.ui(text(this, CX, 114, '장비는 팔지 않는다. 재료를 받고 소모품을 판다. 무거운(값싼) 재료부터 낸다.', 14, COLORS.dim, 0.5));
    this.ui(text(this, CX, 140, `내 재료 가치 ${bagValue(r.materials)} · ${bagWeight(r.materials).toFixed(1)}kg`, 15, COLORS.text, 0.5));
    const full = r.canopyDur >= canopyInfo(r.canopy).durability;
    const items = [
      { label: `회복약\n전투 중 체력 ${Math.round(sh.potion.heal * 100)}% 회복\n가치 ${price(sh.potion)}`, cost: price(sh.potion), ok: true, buy: () => (r.consumables.potion += 1) },
      { label: `진정제\n전투 중 공포 -${sh.tonic.fear}\n가치 ${price(sh.tonic)}`, cost: price(sh.tonic), ok: true, buy: () => (r.consumables.tonic += 1) },
      { label: `낙하산 수선\n내구도 +1\n가치 ${price(sh.repair)}`, cost: price(sh.repair), ok: !full, buy: () => repairCanopy(r, 1) },
    ];
    items.forEach((it, i) =>
      this.ui(
        button(this, CX + (i - 1) * 240, 270, 220, 120, it.label, () => {
          if (!payValue(r.materials, it.cost)) return;
          it.buy();
          this.showShop();
        }, { key: NUM_KEYS[i], size: 15, enabled: it.ok && bagValue(r.materials) >= it.cost }),
      ),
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
    const mats = rareMats(r.floor);
    const scroll = this.rollNewScroll();
    const resume = state.fallResume!;
    const maxDur = canopyInfo(r.canopy).durability;
    this.ui(text(this, CX, 86, '히든 방 — 잊힌 보물창고', 24, '#d6b8ff', 0.5));
    this.ui(text(this, CX, 120, '하나만 챙겨서 다시 뛰어내릴 수 있다.', 16, COLORS.dim, 0.5));
    const opts: { label: string; pick: () => void; enabled?: boolean }[] = [
      { label: `귀한 재료\n\n${describeBag(mats).replaceAll(", ", "\n")}\n(+${bagWeight(mats).toFixed(1)}kg)`, pick: () => gainMaterials(r, mats) },
      {
        label: scroll ? `레시피 두루마리\n\n${recipeName(recipeById(scroll))}\n(0kg, 탈출해야 등록)` : '레시피 두루마리\n\n(새로 배울 것이 없다)',
        pick: () => scroll && r.scrolls.push(scroll),
        enabled: !!scroll,
      },
      {
        label: `낙하산 수선\n\n내구도 ${resume.durability} → ${maxDur}`,
        pick: () => (resume.durability = maxDur),
        enabled: resume.durability < maxDur,
      },
      { label: `유령 비단\n\n이번 판 동안\n무게 ${BALANCE.fall.hidden.silkWeight}kg`, pick: () => (r.silk = true), enabled: !r.silk },
    ];
    opts.forEach((o, i) =>
      this.ui(
        button(this, CX + (i - 1.5) * 225, 280, 210, 180, o.label, () => {
          o.pick();
          this.scene.start('Fall');
        }, { key: NUM_KEYS[i], size: 14, enabled: o.enabled ?? true, color: 0x2a1f3a }),
      ),
    );
  }

  // ---------- 탈출구: 뛰어내릴까? ----------

  private showEscape(forced: boolean, headline?: string) {
    this.clear();
    const r = this.run;
    const exitType = this.data_.mode === 'exit' ? this.room.exits[this.data_.exit].type : 'window';
    if (headline) this.ui(text(this, CX, 74, headline, 15, COLORS.good, 0.5).setWordWrapWidth(900).setAlign('center'));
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
      `무게 ${w}kg (장비 ${gearWeight(r)} + 재료 ${bagWeight(r.materials).toFixed(1)}${r.silk ? ` ${BALANCE.fall.hidden.silkWeight} 비단` : ''}) / 적정 ${cn.optimal}kg  (최대 ${maxDeployWeight(r.canopy)}kg)`,
      `낙하 속도 ${Math.round(fp.fallSpeed)} · 조작 ${Math.round(fp.steerFactor * 100)}% · 약 ${Math.round(fp.distance / fp.fallSpeed)}초`,
      `낙하산 내구도 ${r.canopyDur} / ${cn.durability}${r.canopyDur === 0 ? '  ← 한 번만 맞아도 추락!' : ''}`,
      r.fear >= 3 ? `공포 ${r.fear}: 낙하 중에도 앞이 어둡다` : `공포 ${r.fear}`,
      `무사히 착지하면: 재료 가치 ${bagValue(r.materials)}${r.scrolls.length ? ` + 레시피 ${r.scrolls.length}장 등록` : ''}`,
    ];
    const over = w > cn.optimal;
    this.ui(text(this, 60, 136, '지금 뛰어내리면', 16, COLORS.dim));
    this.ui(text(this, 60, 160, lines.join('\n'), 14, w > maxDeployWeight(r.canopy) ? COLORS.bad : over ? COLORS.gold : COLORS.good));

    const deployable = canDeploy(r);
    const gearOnlyTooHeavy = gearWeight(r) > maxDeployWeight(r.canopy);
    this.ui(
      text(
        this,
        60,
        292,
        deployable
          ? '재료를 버려 가볍게 할 수 있다 (장비는 버릴 수 없다)'
          : gearOnlyTooHeavy
            ? '장비만으로도 너무 무겁다! 마을에서 더 가벼운 장비를 골라야 한다.'
            : `너무 무거워 낙하산을 펼 수 없다! ${(w - maxDeployWeight(r.canopy)).toFixed(1)}kg 이상 버려야 한다.`,
        14,
        deployable ? COLORS.dim : COLORS.bad,
      ),
    );
    const have = MAT_IDS.filter((id) => (r.materials[id] ?? 0) > 0).slice(0, 5);
    have.forEach((id, i) => {
      const m = MATERIALS[id];
      this.ui(
        button(this, 110 + i * 150, 345, 140, 44, `${m.name} ×${r.materials[id]}\n1개 버리기 -${m.weight}kg`, () => {
          r.materials[id]! -= 1;
          this.showEscape(forced, headline);
        }, { key: NUM_KEYS[i], size: 11 }),
      );
    });
    if (over && bagWeight(r.materials) > 0) {
      this.ui(
        button(this, 110 + Math.min(5, have.length) * 150, 345, 140, 44, '적정 무게까지\n값싼 것부터 버리기', () => {
          // 무게 대비 가치가 낮은 재료부터 버린다
          const order = MAT_IDS.filter((id) => r.materials[id]).sort(
            (a, b) => MATERIALS[a].value / MATERIALS[a].weight - MATERIALS[b].value / MATERIALS[b].weight,
          );
          for (const id of order) {
            while ((r.materials[id] ?? 0) > 0 && totalWeight(r) > cn.optimal) r.materials[id]! -= 1;
          }
          this.showEscape(forced, headline);
        }, { key: 'D', size: 11, color: 0x3a2f1f }),
      );
    }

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
