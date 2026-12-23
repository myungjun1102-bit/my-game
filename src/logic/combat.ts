import { BALANCE } from '../balance';
import { PartEffect, Skill, SKILLS, Stats } from './items';
import { MATERIALS, MatId } from './materials';
import { IntentKind, Monster, Part, Reaction, enemyBaseStats } from './monsters';
import { Rng } from './rng';

/**
 * 주고받는 리듬 전투 (2026-12-23 사용자 결정): 용사 혼자 vs 적 1마리. 노드 줄은 없다.
 * - 몬스터마다 템포(박자 간격)가 있고, 박자에 맞춰 공격 묶음(예: 쿵, 쿵, 쾅 = 약·약·강)을 친다.
 *   박자는 소리가 아니라 몬스터의 모션으로 보인다: 평소엔 박자마다 몸을 들썩이고, 공격마다 준비 동작 → 덤벼듦.
 * - 덤벼드는 순간 패링 키 → 피해 0, 작은 반격, MP·콤보. 못 막으면 맞는다 (강타는 의도대로: 공격·공포·낙하산 찢기).
 *   너무 일찍 누르면 빈틈: 잠깐 공격을 못 하고, 그 사이 맞으면 피해 ×1.5.
 * - 공격 묶음이 끝나면 몬스터에게 빈틈(몇 박자)이 생긴다. 같은 박자로 공격 키 → 반격 (콤보 피해↑).
 *   묶음을 전부 막았으면 반격이 더 세고, 강타를 막으면 빈틈이 한 박자 길어진다.
 * - 박자가 아니면(엇박) 피해는 같지만 콤보가 끊기고 1초 동안 공격을 못 한다 (막 누르면 손해). 빈틈이 아닐 때 치면 약하다.
 * - 합(켜고 끌 수 있음, 2026-12-23): 몬스터 공격이 맞는 순간과 내 공격이 딱 겹치면 둘 다 피해 없음.
 * - 스킬은 MP만 있으면 아무 때나 바로 나간다. 도감 보기·재료 던지기·소모품도 바로.
 * - 무거우면 휘두르는 게 느려져(공격 뒤 다시 치기까지 시간↑) 빈틈의 박자를 다 못 친다.
 * - 때리는 부위는 무작위: 약점을 모르면 균등, 도감에 약점이 있으면 약점 60%, 도감 보기를 쓰면 80%.
 * - 지능 높은 적(정예·보스 등)은 같은 부위를 연달아 노리면 막고 반격한다.
 * - 공포가 높으면 박자 들썩임이 작아지고, 패링 창이 좁아지고, 강타 의도가 ???로 가려진다.
 */

export const INTENT_LABEL: Record<IntentKind, string> = {
  attack: '공격',
  fear: '공포 공격',
  tear: '낙하산 찢기',
};

export const REACTION_LABEL: Record<Reaction, string> = { weak: '약점!', normal: '보통', hard: '단단함' };

export interface Enemy extends Stats {
  monster: Monster;
  name: string;
  maxHp: number;
  elite: boolean;
  smart: boolean;
  blindHits: number;
  slowed: boolean;
  weakened: boolean;
}

export type PlayerAction =
  | { type: 'skill'; skill: string }
  | { type: 'look' }
  | { type: 'throw'; mat: MatId }
  | { type: 'item'; id: 'potion' | 'tonic' };

/** perfect/good = 빈틈에 박자 맞춘 반격, poke = 빈틈 아닐 때 공격(약함), off = 엇박(피해는 같고 콤보 끊김+1초 못 침), miss = 못 침, clash = 합 */
export type Judge = 'perfect' | 'good' | 'poke' | 'off' | 'miss' | 'clash';

/** 몬스터 공격 한 번 (박자 위) */
export interface Strike {
  /** 맞는 시각 */
  t: number;
  /** 묶음의 마지막 = 강타 (의도대로) */
  heavy: boolean;
  intent: IntentKind;
  hidden: boolean;
  /** 준비 동작 길이(초) */
  windup: number;
  done: boolean;
  parried: boolean;
}

/** 화면용: 다음 공격까지 남은 시간 (준비 동작 진행도) */
export interface EnemyAttack {
  intent: IntentKind;
  hidden: boolean;
  heavy: boolean;
  t: number;
  total: number;
}

export type Phase = 'idle' | 'phrase' | 'open';

export interface Battle {
  floor: number;
  p: Stats & { maxHp: number };
  e: Enemy;
  /** 몬스터 박자 간격(초) */
  beat: number;
  /** 박자 0번의 시각 (박자 k = origin + k × beat) */
  origin: number;
  phase: Phase;
  /** 지금 묶음의 공격들 */
  strikes: Strike[];
  /** 빈틈 박자 번호들 (이 박자에 맞춰 치면 반격) */
  openBeats: number[];
  /** 다음 단계가 시작되는 박자 번호 */
  nextPhaseBeat: number;
  /** 이번 묶음을 전부 막았는지 */
  cleanPhrase: boolean;
  /** 이미 친 박자 (한 박자에 한 번) */
  usedBeats: number[];
  combo: number;
  /** 공격 뒤 다음 공격까지 남은 시간 (엇박 벌칙·무게) */
  recoverT: number;
  mp: number;
  /** 다음 강타의 의도 (머리 위에 보임) */
  intent: IntentKind;
  intentHidden: boolean;
  /** 화면용: 다가오는 공격 */
  attack: EnemyAttack | null;
  /** 패링 실패: 공격 못 하는 남은 시간, 이 시간 안에 맞으면 피해 ×1.5 (빈틈) */
  freezeT: number;
  /** 패링 성공: 내 '기세'(피해 +30%) 남은 시간 */
  momentumT: number;
  gaugeMult: number;
  usesLeft: Record<string, number>;
  smoke: boolean;
  revealed: boolean;
  seen: Record<string, Reaction>;
  lastPart: string | null;
  sameStreak: number;
  killPart: string | null;
  over: null | 'win' | 'lose';
  time: number;
}

export interface BattleLog {
  actor: 'player' | 'enemy';
  text: string;
  damage?: number;
  part?: string;
  reaction?: Reaction;
  kind?: 'parry' | 'miss' | 'enemyParry' | 'beat' | 'skill' | 'opening' | 'clash';
  /** 박자 판정 (기본 공격) */
  judge?: Judge;
}

export interface StepResult {
  logs: BattleLog[];
  fearDelta: number;
  canopyDelta: number;
  /** 처음 때려 본 부위 (도감에 기록) */
  discovered: { part: string; reaction: Reaction }[];
  /** 쓴 재료·소모품 (바깥 상태에서 빼야 함) */
  used: { mat?: MatId; item?: 'potion' | 'tonic' }[];
}

export interface BattleCtx {
  rng: Rng;
  fear: number;
  /** 도감에 기록된 이 몬스터의 부위 반응 */
  known: Record<string, Reaction>;
  /** 무게 → 휘두르기 배율 (1 = 가벼움) */
  gaugeMult: number;
  /** 합 켜짐: 몬스터 공격과 내 공격이 딱 겹치면 둘 다 무효 */
  clash?: boolean;
}

const emptyResult = (): StepResult => ({ logs: [], fearDelta: 0, canopyDelta: 0, discovered: [], used: [] });

export function startBattle(
  ps: Stats,
  currentHp: number,
  monster: Monster,
  floor: number,
  elite: boolean,
  skills: string[],
  ctx: BattleCtx,
): Battle {
  const es = enemyBaseStats(floor, monster, elite);
  const usesLeft: Record<string, number> = {};
  for (const s of skills) if (SKILLS[s].uses) usesLeft[s] = SKILLS[s].uses!;
  const r = BALANCE.rhythm;
  const b: Battle = {
    floor,
    p: { ...ps, maxHp: ps.hp, hp: currentHp },
    e: {
      ...es,
      monster,
      name: `${elite ? '정예 ' : ''}${monster.name}`,
      maxHp: es.hp,
      elite,
      smart: elite || !!monster.smart,
      blindHits: 0,
      slowed: false,
      weakened: false,
    },
    beat: monster.beat,
    origin: r.startDelay,
    phase: 'idle',
    strikes: [],
    openBeats: [],
    nextPhaseBeat: r.idleBeats,
    cleanPhrase: true,
    usedBeats: [],
    combo: 0,
    recoverT: 0,
    mp: r.mpStart,
    intent: 'attack',
    intentHidden: false,
    attack: null,
    freezeT: 0,
    momentumT: 0,
    gaugeMult: ctx.gaugeMult,
    usesLeft,
    smoke: false,
    revealed: false,
    seen: {},
    lastPart: null,
    sameStreak: 0,
    killPart: null,
    over: null,
    time: 0,
  };
  nextIntent(b, ctx);
  return b;
}

export function rollIntent(rng: Rng, m: Monster): IntentKind {
  const w = m.intents;
  const kinds = (Object.keys(w) as IntentKind[]).filter((k) => w[k] > 0);
  const total = kinds.reduce((s, k) => s + w[k], 0);
  let r = rng() * total;
  for (const k of kinds) {
    r -= w[k];
    if (r < 0) return k;
  }
  return kinds[0];
}

function nextIntent(b: Battle, ctx: BattleCtx) {
  b.intent = rollIntent(ctx.rng, b.e.monster);
  b.intentHidden = ctx.rng() < intentHideChance(ctx.fear, knowsWeakness(ctx.known, b.e.monster));
}

/** 박자 k의 시각 */
export function beatTime(b: Battle, k: number): number {
  return b.origin + k * b.beat;
}

/** 지금과 가장 가까운 박자 번호와 어긋난 정도(초) */
export function nearestBeat(b: Battle, t = b.time): { k: number; off: number } {
  const k = Math.round((t - b.origin) / b.beat);
  return { k, off: Math.abs(t - beatTime(b, k)) };
}

/** 몬스터가 느려지면(다리·날개) 박자가 길어진다. 박자 원점을 지금으로 다시 맞춘다 */
function setBeat(b: Battle, beat: number) {
  const cur = (b.time - b.origin) / b.beat;
  b.beat = beat;
  b.origin = b.time - cur * beat;
}

/** 공포가 높으면 박자 들썩임(모션)이 작아진다: 1 = 또렷, 작을수록 흐릿 */
export function beatCue(fear: number): number {
  const r = BALANCE.rhythm;
  return Math.max(r.cueMin, 1 - Math.max(0, fear - r.cueFadeFrom + 1) * r.cueFadePer);
}

/** 무거우면 휘두른 뒤 다시 치기까지 오래 걸린다 */
export function swingRecover(gaugeMult: number): number {
  return BALANCE.rhythm.recover / gaugeMult;
}

export function skillMp(id: string): number {
  return SKILLS[id].mp ?? 0;
}

export function canUseSkill(b: Battle, id: string): boolean {
  if (b.mp < skillMp(id)) return false;
  if (id in b.usesLeft && b.usesLeft[id] <= 0) return false;
  return true;
}

/** 콤보 피해 배율 */
export function comboMult(combo: number): number {
  const r = BALANCE.rhythm;
  return 1 + Math.min(r.comboMax, combo * r.comboStep);
}

/** 공포 때문에 적의 다음 행동이 ???로 흐려질 확률 (약점을 아는 적이면 절반) */
export function intentHideChance(fear: number, knowsWeak: boolean): number {
  const f = BALANCE.fear;
  const c = Math.min(f.intentHideMax, Math.max(0, (fear - f.intentHideFrom + 1) * f.intentHidePer));
  return knowsWeak ? c / 2 : c;
}

/** 공포가 아주 높으면 도감에 적어 둔 부위 반응이 떠오르지 않는다 (약점을 아는 적은 예외) */
export function partsForgotten(fear: number, knowsWeak: boolean): boolean {
  return fear >= BALANCE.fear.forgetPartsAt && !knowsWeak;
}

/** 패링 타이밍 창(초): 공포가 높을수록 좁다 */
export function parryWindow(fear: number): number {
  const c = BALANCE.combat;
  return Math.max(c.parryWindowMin, c.parryWindow - fear * c.parryWindowPerFear);
}

/** 적의 예상 피해 (내 방어 반영) */
export function intentDamage(b: Battle, intent: IntentKind = b.intent): number {
  const c = BALANCE.combat;
  if (intent === 'tear') return 0;
  const mult = (b.e.weakened ? c.weakenMult : 1) * (intent === 'fear' ? c.fearAttackMult : 1);
  return Math.max(1, Math.round(b.e.atk * mult - b.p.def));
}

export function knowsWeakness(known: Record<string, Reaction>, m: Monster): boolean {
  return m.parts.some((p) => p.reaction === 'weak' && known[p.id] === 'weak');
}

export function throwDamage(mat: MatId, floor: number): number {
  const c = BALANCE.combat;
  return Math.round(c.throwBase + MATERIALS[mat].value * c.throwPerValue + floor * c.throwPerFloor);
}

function applyEffect(b: Battle, effect: PartEffect | undefined, logs: BattleLog[]) {
  const c = BALANCE.combat;
  if (effect === 'blind') {
    b.e.blindHits = c.blindTurns;
    logs.push({ actor: 'player', text: '눈을 맞혔다! 적이 잘 못 본다' });
  } else if (effect === 'slow' && !b.e.slowed) {
    b.e.slowed = true;
    setBeat(b, b.beat / c.slowMult);
    logs.push({ actor: 'player', text: '적이 느려졌다' });
  } else if (effect === 'weaken' && !b.e.weakened) {
    b.e.weakened = true;
    logs.push({ actor: 'player', text: '적의 힘이 빠졌다' });
  }
}

function damageEnemy(b: Battle, d: number, part: string | null) {
  b.e.hp = Math.max(0, b.e.hp - d);
  if (b.e.hp <= 0) {
    b.over = 'win';
    b.killPart = part;
  }
}

function damagePlayer(b: Battle, d: number) {
  b.p.hp = Math.max(0, b.p.hp - d);
  if (b.p.hp <= 0) b.over = 'lose';
}

/** 지금 아는 약점 (도감 기록 + 이번 전투에서 맞힌 것). 공포로 지워졌으면 도감 보기 전엔 모름 */
export function knownWeakPart(b: Battle, ctx: BattleCtx): string | null {
  const m = b.e.monster;
  const rec = { ...ctx.known, ...b.seen };
  const weak = m.parts.find((p) => p.reaction === 'weak' && rec[p.id] === 'weak');
  if (!weak) return null;
  if (!b.revealed && partsForgotten(ctx.fear, knowsWeakness(ctx.known, m))) return null;
  return weak.id;
}

/** 자동 공격이 노리는 부위 확률 */
export function partOdds(b: Battle, ctx: BattleCtx): Record<string, number> {
  const parts = b.e.monster.parts;
  const weak = knownWeakPart(b, ctx);
  const out: Record<string, number> = {};
  if (!weak) {
    for (const p of parts) out[p.id] = 1 / parts.length;
    return out;
  }
  const w = b.revealed ? BALANCE.combat.weakOddsRevealed : BALANCE.combat.weakOddsKnown;
  for (const p of parts) out[p.id] = p.id === weak ? w : (1 - w) / (parts.length - 1);
  return out;
}

function pickPart(b: Battle, ctx: BattleCtx): Part {
  const odds = partOdds(b, ctx);
  let r = ctx.rng();
  for (const p of b.e.monster.parts) {
    r -= odds[p.id];
    if (r < 0) return p;
  }
  return b.e.monster.parts[b.e.monster.parts.length - 1];
}

/** 부위 하나를 때린다 (기본 공격·스킬 공통). power = 공격력 배율 */
function strike(b: Battle, ctx: BattleCtx, res: StepResult, name: string, power: number, hits: number, opts: { ignoreDef?: boolean; forceEffect?: PartEffect; judge?: Judge; kind?: BattleLog['kind'] }) {
  const c = BALANCE.combat;
  const logs = res.logs;
  const parts = b.e.monster.parts;
  const target: Part = pickPart(b, ctx);
  const streak = b.lastPart === target.id ? b.sameStreak + 1 : 1;
  if (b.e.smart && streak >= c.enemyParryStreak) {
    // 지능 높은 적: 같은 부위 연타를 읽고 막는다
    const d = Math.max(1, Math.round(b.e.atk * c.enemyParryCounter - b.p.def));
    b.lastPart = null;
    b.sameStreak = 0;
    b.combo = 0;
    logs.push({ actor: 'enemy', text: `${target.name}을(를) 또 노리자 막고 반격했다!`, damage: d, kind: 'enemyParry' });
    damagePlayer(b, d);
    return;
  }
  b.lastPart = target.id;
  b.sameStreak = streak;
  const boost = b.momentumT > 0 ? 1 + c.momentumBoost : 1;
  let weakHit = false;
  for (let i = 0; i < hits && !b.over; i++) {
    const mult = c.reactionMult[target.reaction];
    const d = Math.max(1, Math.round(b.p.atk * power * mult * boost - (opts.ignoreDef ? 0 : b.e.def)));
    logs.push({ actor: 'player', text: `${name} → ${target.name}`, damage: d, part: target.id, reaction: target.reaction, judge: opts.judge, kind: opts.kind });
    if (!(target.id in ctx.known) && !res.discovered.some((x) => x.part === target.id)) {
      res.discovered.push({ part: target.id, reaction: target.reaction });
    }
    b.seen[target.id] = target.reaction;
    if (target.reaction === 'weak') weakHit = true;
    damageEnemy(b, d, target.id);
    if (!b.over) applyEffect(b, opts.forceEffect ?? target.effect, logs);
  }
  if (weakHit) res.fearDelta -= BALANCE.fear.weakHitReduce;
  void parts;
}

/** 스킬·도감 보기·재료 던지기·소모품: 박자와 상관없이 바로 나간다. 못 쓰면 아무 일도 없다 */
export function useAction(b: Battle, action: PlayerAction, ctx: BattleCtx): StepResult {
  const res = emptyResult();
  if (b.over) return res;
  const logs = res.logs;

  if (action.type === 'look') {
    if (b.revealed) return res;
    b.revealed = true;
    logs.push({ actor: 'player', text: '도감을 펼쳐 기록을 떠올렸다' });
    return res;
  }
  if (action.type === 'throw') {
    const d = throwDamage(action.mat, b.floor);
    res.used.push({ mat: action.mat });
    logs.push({ actor: 'player', text: `${MATERIALS[action.mat].name}을(를) 던졌다`, damage: d, kind: 'skill' });
    damageEnemy(b, d, null);
    return res;
  }
  if (action.type === 'item') {
    res.used.push({ item: action.id });
    if (action.id === 'potion') {
      const h = Math.round(b.p.maxHp * BALANCE.shop.potion.heal);
      b.p.hp = Math.min(b.p.maxHp, b.p.hp + h);
      logs.push({ actor: 'player', text: `회복약: 체력 +${h}` });
    } else {
      res.fearDelta -= BALANCE.shop.tonic.fear;
      logs.push({ actor: 'player', text: `진정제: 공포 -${BALANCE.shop.tonic.fear}` });
    }
    return res;
  }

  if (!canUseSkill(b, action.skill)) return res;
  const sk: Skill = SKILLS[action.skill];
  b.mp -= skillMp(sk.id);
  if (sk.id in b.usesLeft) b.usesLeft[sk.id] -= 1;

  if (sk.kind === 'heal') {
    const h = Math.round(b.p.maxHp * (sk.power ?? 0));
    b.p.hp = Math.min(b.p.maxHp, b.p.hp + h);
    logs.push({ actor: 'player', text: `${sk.name}: 체력 +${h}`, kind: 'skill' });
    return res;
  }
  if (sk.kind === 'calm') {
    res.fearDelta -= sk.power ?? 0;
    logs.push({ actor: 'player', text: `${sk.name}: 공포 -${sk.power}`, kind: 'skill' });
    return res;
  }
  if (sk.kind === 'smoke') {
    b.smoke = true;
    logs.push({ actor: 'player', text: '연막을 피웠다', kind: 'skill' });
    return res;
  }
  strike(b, ctx, res, sk.name, sk.power ?? 1, sk.hits ?? 1, { ignoreDef: sk.ignoreDef, forceEffect: sk.forceEffect, kind: 'skill' });
  if (sk.kind === 'stun' && !b.over) {
    // 견제: 남은 공격 묶음을 끊는다 (곧바로 빈틈)
    const left = b.strikes.filter((x) => !x.done);
    if (left.length) {
      for (const x of left) x.done = true;
      logs.push({ actor: 'player', text: '견제로 적의 공격을 끊었다' });
    } else logs.push({ actor: 'player', text: '적이 움찔했다' });
  }
  return res;
}

/**
 * 공격 키. 가장 가까운 몬스터 박자로 판정한다.
 * - 빈틈 박자에 맞추면 반격 (퍼펙트/굿, 콤보↑, MP, 묶음을 다 막았으면 더 셈).
 * - 빈틈이 아닌데 박자에 맞추면 약한 공격 (콤보 유지 안 됨).
 * - 박자가 아니면 엇박: 아주 약하고 콤보가 끊기며 1초 동안 공격 불가.
 */
export function pressAttack(b: Battle, ctx: BattleCtx): StepResult {
  const r = BALANCE.rhythm;
  const res = emptyResult();
  if (b.over || b.recoverT > 0) return res;
  if (b.freezeT > 0) {
    res.logs.push({ actor: 'player', text: '빈틈이라 손이 안 나간다', judge: 'miss', kind: 'beat' });
    return res;
  }
  // 합: 몬스터 공격이 맞는 순간과 내 공격이 딱 겹치면 둘 다 피해 없음 (켜고 끌 수 있음)
  const incoming = b.strikes.find((x) => !x.done);
  if (ctx.clash && incoming && incoming.t - b.time <= r.clashWindow) {
    incoming.done = true;
    incoming.parried = true;
    b.recoverT = swingRecover(b.gaugeMult);
    res.logs.push({ actor: 'player', text: '합! 서로 튕겨 냈다', judge: 'clash', kind: 'clash' });
    return res;
  }
  const { k, off } = nearestBeat(b);
  const inOpening = b.openBeats.includes(k) || b.openBeats.includes(Math.floor((b.time - b.origin) / b.beat));
  if (off > r.goodWindow || b.usedBeats.includes(k)) {
    // 엇박: 피해는 그대로(빈틈이면 반격 기본, 아니면 툭), 대신 콤보가 끊기고 1초 동안 못 친다 → 막 누르면 손해
    b.combo = 0;
    b.recoverT = r.offbeatLock;
    strike(b, ctx, res, '엇박 공격', r.basicPower * (inOpening ? 1 : r.pokeMult), 1, { judge: 'off', kind: 'beat' });
    return res;
  }
  b.usedBeats.push(k);
  if (b.usedBeats.length > 8) b.usedBeats.shift();
  b.recoverT = swingRecover(b.gaugeMult);
  if (!b.openBeats.includes(k)) {
    strike(b, ctx, res, '공격', r.basicPower * r.pokeMult, 1, { judge: 'poke', kind: 'beat' });
    return res;
  }
  const judge: Judge = off <= r.perfectWindow ? 'perfect' : 'good';
  const power = r.basicPower * (judge === 'perfect' ? r.perfectMult : 1) * comboMult(b.combo) * (b.cleanPhrase ? r.cleanBonus : 1);
  b.combo += 1;
  b.mp = Math.min(r.mpMax, b.mp + (judge === 'perfect' ? r.mpPerfect : r.mpGood));
  strike(b, ctx, res, judge === 'perfect' ? '반격!' : '반격', power, 1, { judge, kind: 'beat' });
  return res;
}

function resolveEnemy(b: Battle, atk: Strike, ctx: BattleCtx, res: StepResult) {
  const c = BALANCE.combat;
  const logs = res.logs;
  const label = INTENT_LABEL[atk.intent];
  if (b.smoke) {
    b.smoke = false;
    logs.push({ actor: 'enemy', text: `${label} → 연막으로 피했다` });
    return;
  }
  if (b.e.blindHits > 0) {
    b.e.blindHits -= 1;
    if (ctx.rng() < c.blindMiss) {
      logs.push({ actor: 'enemy', text: `${label} → 빗나갔다` });
      return;
    }
  }
  if (!atk.heavy) {
    // 약타: 의도와 상관없이 가벼운 공격
    const open = b.freezeT > 0;
    const d = Math.max(1, Math.round(intentDamage(b, 'attack') * c.lightMult * (open ? c.earlyMult : 1)));
    logs.push({ actor: 'enemy', text: open ? '쿵 (빈틈!)' : '쿵', damage: d });
    damagePlayer(b, d);
    return;
  }
  if (atk.intent === 'tear') {
    res.canopyDelta -= 1;
    logs.push({ actor: 'enemy', text: '낙하산을 찢었다! (내구도 -1)' });
    return;
  }
  const open = b.freezeT > 0;
  const d = Math.round(intentDamage(b, atk.intent) * (open ? c.earlyMult : 1));
  const tag = open ? ' (빈틈!)' : '';
  if (atk.intent === 'fear') {
    const gain = knowsWeakness(ctx.known, b.e.monster) ? Math.ceil(c.fearAttackGain / 2) : c.fearAttackGain;
    res.fearDelta += gain;
    logs.push({ actor: 'enemy', text: `공포 공격 (공포 +${gain})${tag}`, damage: d });
  } else {
    logs.push({ actor: 'enemy', text: `공격${tag}`, damage: d });
  }
  damagePlayer(b, d);
}

/** 다음 공격 묶음을 박자 위에 놓는다 */
function startPhrase(b: Battle, ctx: BattleCtx, k0: number) {
  const r = BALANCE.rhythm;
  const ps = b.e.monster.phrases;
  const offs = ps[Math.floor(ctx.rng() * ps.length) % ps.length];
  const last = offs[offs.length - 1];
  b.strikes = offs.map((o: number, i: number) => {
    const heavy = o === last;
    // 준비 동작: 앞 공격과 겹치지 않게, 강타는 길게
    const gap = i === 0 ? o : o - offs[i - 1];
    const windup = Math.min(gap * b.beat * 0.9, (heavy ? r.heavyWindup : r.lightWindup) * b.beat);
    return { t: beatTime(b, k0 + o), heavy, intent: heavy ? b.intent : 'attack', hidden: heavy && b.intentHidden, windup, done: false, parried: false };
  });
  b.phase = 'phrase';
  b.cleanPhrase = true;
  b.openBeats = [];
  b.nextPhaseBeat = Math.ceil(k0 + last) + 1;
}

/** 시간을 dt초 흘린다 */
export function tick(b: Battle, dt: number, ctx: BattleCtx): StepResult {
  const r = BALANCE.rhythm;
  const res = emptyResult();
  if (b.over) return res;
  b.time += dt;
  b.freezeT = Math.max(0, b.freezeT - dt);
  b.momentumT = Math.max(0, b.momentumT - dt);
  b.recoverT = Math.max(0, b.recoverT - dt);

  // 몬스터 공격이 들어온다 (패링 못 했으면 맞음)
  for (const st of b.strikes) {
    if (!st.done && b.time >= st.t) {
      st.done = true;
      b.cleanPhrase = false;
      b.combo = 0;
      resolveEnemy(b, st, ctx, res);
      if (b.over) return res;
    }
  }
  const next = b.strikes.find((st) => !st.done);
  b.attack = next && next.t - b.time <= next.windup ? { intent: next.intent, hidden: next.hidden, heavy: next.heavy, t: next.t - b.time, total: next.windup } : null;

  // 단계 넘기기: 대기(박자 들썩임) → 공격 묶음 → 빈틈 → 대기 …
  const kNow = (b.time - b.origin) / b.beat;
  if (b.phase === 'idle' && kNow >= b.nextPhaseBeat - 1) {
    startPhrase(b, ctx, b.nextPhaseBeat - 1);
  } else if (b.phase === 'phrase' && !next && kNow >= b.nextPhaseBeat - 0.5) {
    // 빈틈: 강타를 막았으면 한 박자 더
    const heavyParried = b.strikes.some((st) => st.heavy && st.parried);
    const n = r.openBeats + (heavyParried ? r.heavyParryExtra : 0);
    const k1 = b.nextPhaseBeat;
    b.openBeats = Array.from({ length: n }, (_, i) => k1 + i);
    b.phase = 'open';
    b.nextPhaseBeat = k1 + n;
    res.logs.push({ actor: 'enemy', text: b.cleanPhrase ? '완벽히 막았다! 빈틈이다' : '빈틈이다', kind: 'opening' });
    nextIntent(b, ctx);
  } else if (b.phase === 'open' && kNow >= b.nextPhaseBeat - 0.5) {
    b.phase = 'idle';
    b.openBeats = [];
    b.strikes = [];
    b.nextPhaseBeat += r.idleBeats;
  }
  return res;
}

/**
 * 패링 키: 다가오는 공격이 맞기 직전(창 안)이면 성공.
 * - 성공: 피해 0, 작은 반격, MP, 콤보 +1, 3초 기세(피해 +30%). 강타를 막으면 빈틈 +1박자.
 * - 실패(창 밖, 공격이 없을 때 포함): 0.6초 빈틈 → 공격 불가, 그 안에 맞으면 피해 ×1.5.
 */
export function pressParry(b: Battle, ctx: BattleCtx): StepResult {
  const c = BALANCE.combat;
  const r = BALANCE.rhythm;
  const res = emptyResult();
  if (b.over) return res;
  const st = b.strikes.find((x) => !x.done);
  if (st && st.t - b.time <= parryWindow(ctx.fear)) {
    st.done = true;
    st.parried = true;
    const d = Math.max(1, Math.round(b.p.atk * c.parryCounter * (st.heavy ? 2 : 1)));
    b.momentumT = c.parryBuffTime;
    b.combo += 1;
    b.mp = Math.min(r.mpMax, b.mp + (st.heavy ? r.mpParryHeavy : r.mpParry));
    res.logs.push({ actor: 'player', text: st.heavy ? '강타 패링! 반격' : '패링!', damage: d, kind: 'parry' });
    damageEnemy(b, d, null);
  } else {
    b.freezeT = c.missFreeze;
    res.logs.push({ actor: 'player', text: '패링 실패! 빈틈', kind: 'miss' });
  }
  return res;
}

/** 무게가 바뀌면(재료를 던지면) 휘두르는 속도를 다시 잰다 */
export function retempo(b: Battle, gaugeMult: number): void {
  b.gaugeMult = gaugeMult;
}

/**
 * 끝까지 돌린다 (밸런스 시뮬레이션용).
 * parryRate: 몬스터 공격을 막는 비율, hitRate: 빈틈 박자를 맞히는 비율(그중 절반 퍼펙트). MP가 차면 첫 공격 스킬을 쓴다.
 */
export function autoBattle(b: Battle, skills: string[], ctx: BattleCtx, parryRate = 0, hitRate = 0.85): Battle {
  const hitSkill = skills.find((s) => SKILLS[s].kind === 'hit' || SKILLS[s].kind === 'stun');
  const decided = new Set<Strike>();
  while (!b.over && b.time < 600) {
    tick(b, 0.02, ctx);
    const st = b.strikes.find((x) => !x.done);
    if (st && !decided.has(st) && st.t - b.time <= parryWindow(ctx.fear) * 0.8) {
      decided.add(st);
      if (ctx.rng() < parryRate) pressParry(b, ctx);
    }
    const { k, off } = nearestBeat(b);
    if (b.openBeats.includes(k) && off <= 0.011 && !b.usedBeats.includes(k) && b.recoverT <= 0) {
      if (ctx.rng() < hitRate) {
        const save = b.time;
        b.time = ctx.rng() < 0.5 ? beatTime(b, k) : beatTime(b, k) + BALANCE.rhythm.perfectWindow + 0.01;
        pressAttack(b, ctx);
        b.time = save;
      } else b.usedBeats.push(k);
    }
    if (hitSkill && canUseSkill(b, hitSkill)) useAction(b, { type: 'skill', skill: hitSkill }, ctx);
  }
  return b;
}
