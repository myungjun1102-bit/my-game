import { BALANCE } from '../balance';
import { PartEffect, Skill, SKILLS, Stats } from './items';
import { MATERIALS, MatId } from './materials';
import { IntentKind, Monster, Part, Reaction, enemyBaseStats } from './monsters';
import { Rng } from './rng';

/**
 * 리듬 전투 (2026-12-15 사용자 변경): 용사 혼자 vs 적 1마리.
 * - 화면 가로로 긴 파이프라인에 흰 노드가 오른쪽에서 왼쪽으로 박자마다 온다. 박자는 내 첫 공격 키로 시작한다 (몬스터는 처음부터 공격).
 *   노드가 판정 칸에 닿을 때 공격 키 → 기본 공격 (정확=퍼펙트, 조금 어긋남=굿). 박자가 아니어도 약하게 들어가지만 콤보가 끊긴다.
 *   연속으로 맞히면 콤보 피해가 오른다. 맞힐 때마다 MP가 찬다.
 * - 박자 빠르기(템포) = 속도. 무거우면 느려진다 (무게 5kg마다 -10%).
 * - 스킬은 MP만 있으면 박자와 상관없이 바로 나간다 (엇박의 재미). 도감 보기·재료 던지기·소모품도 바로.
 * - 적은 자기 리듬(게이지, 화면엔 안 보임)으로 공격한다 → 내 박자 기준으로 정박일 수도 엇박일 수도 있다.
 *   준비 모션(몬스터마다 다름)을 보고 맞기 직전에 패링 키 → 피해 0, 반격, 적 게이지 감소, 3초 기세(내 피해 +30%)·흐트러짐(적 느려짐).
 *   너무 일찍 누르면 빈틈: 잠깐 공격을 못 하고, 그 사이 맞으면 피해 ×1.5.
 * - 때리는 부위는 무작위: 약점을 모르면 균등, 도감에 약점이 있으면 약점 60%, 도감 보기를 쓰면 80%.
 * - 지능 높은 적(정예·보스 등)은 같은 부위를 연달아 노리면 막고 반격한다.
 * - 공포가 높으면 노드가 흐려지다 일부가 안 보이고, 패링 창이 좁아지고, 적 의도가 ???로 가려진다.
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

/** 박자 노드: 판정 칸에 닿는 시각 */
export interface BeatNode {
  t: number;
  /** 공포 때문에 안 보이는 노드 (박자는 그대로 온다) */
  hidden: boolean;
  /** 판정 끝남 (맞힘 또는 놓침) */
  done: boolean;
}

/** start = 리듬을 시작한 첫 공격, off = 엇박 공격(약하게 들어감) */
export type Judge = 'perfect' | 'good' | 'start' | 'off' | 'miss';

export interface EnemyAttack {
  intent: IntentKind;
  hidden: boolean;
  /** 맞기까지 남은 시간 */
  t: number;
  /** 이번 공격의 준비 시간 (모션 진행도 계산용) */
  total: number;
  /** (예전 규칙, 안 씀) */
  early: boolean;
}

export interface Battle {
  floor: number;
  p: Stats & { maxHp: number };
  e: Enemy;
  eGauge: number;
  /** 박자 간격(초) = 템포 */
  beat: number;
  /** 다음 노드가 판정 칸에 닿는 시각 */
  nextBeat: number;
  /** 화면에 보이는 노드들 (지나간 것은 지운다) */
  nodes: BeatNode[];
  combo: number;
  /** 리듬이 돌고 있는지: 첫 공격 키로 시작, 노드를 연달아 놓치면 멈춘다 (몬스터는 기다려 주지 않는다) */
  rhythmOn: boolean;
  /** 손대지 않고 연달아 놓친 노드 수 */
  missStreak: number;
  /** 공격 뒤 다음 공격까지 남은 시간 (연타 방지) */
  recoverT: number;
  mp: number;
  /** 다음 적 공격 (머리 위에 보이는 의도) */
  intent: IntentKind;
  intentHidden: boolean;
  attack: EnemyAttack | null;
  /** 패링 실패: 공격을 못 하는 남은 시간, 이 시간 안에 맞으면 피해 ×1.5 (빈틈) */
  freezeT: number;
  /** 패링 성공: 적 '흐트러짐'(게이지 느려짐), 내 '기세'(피해 +30%) 남은 시간 */
  staggerT: number;
  momentumT: number;
  usesLeft: Record<string, number>;
  smoke: boolean;
  /** 도감 보기를 썼다 → 기록된 부위 반응이 보인다 */
  revealed: boolean;
  /** 이번 전투에서 때려 본 부위 */
  seen: Record<string, Reaction>;
  lastPart: string | null;
  /** 같은 부위를 연달아 맞힌 횟수 */
  sameStreak: number;
  /** 적을 쓰러뜨린 부위 (재료가 달라짐) */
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
  kind?: 'parry' | 'miss' | 'enemyParry' | 'windup' | 'beat' | 'skill';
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
  /** 무게 → 템포 배율 */
  gaugeMult: number;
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
    eGauge: 0,
    beat: beatInterval(ps.speed, ctx.gaugeMult),
    nextBeat: 0,
    nodes: [],
    combo: 0,
    rhythmOn: false,
    missStreak: 0,
    recoverT: 0,
    mp: BALANCE.rhythm.mpStart,
    intent: 'attack',
    intentHidden: false,
    attack: null,
    freezeT: 0,
    staggerT: 0,
    momentumT: 0,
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

export function enemyRate(b: Battle): number {
  const c = BALANCE.combat;
  return b.e.speed * c.gaugePerSpeed * (b.e.slowed ? c.slowMult : 1) * (b.staggerT > 0 ? 1 - c.staggerSlow : 1);
}

/** 박자 간격(초): 속도 10·가벼울 때 baseBeat. 느리거나 무거우면 길어진다 */
export function beatInterval(speed: number, gaugeMult: number): number {
  const r = BALANCE.rhythm;
  return r.baseBeat * (r.refSpeed / Math.max(1, speed)) / gaugeMult;
}

export function skillMp(id: string): number {
  return SKILLS[id].mp ?? 0;
}

export function canUseSkill(b: Battle, id: string): boolean {
  if (b.mp < skillMp(id)) return false;
  if (id in b.usesLeft && b.usesLeft[id] <= 0) return false;
  return true;
}

/** 공포가 높으면 노드가 안 보일 확률 */
export function nodeHideChance(fear: number): number {
  const r = BALANCE.rhythm;
  return Math.min(r.hideMax, Math.max(0, (fear - r.hideFrom + 1) * r.hidePer));
}

/** 공포가 높으면 노드가 흐려진다 (화면용 투명도) */
export function nodeAlpha(fear: number): number {
  const r = BALANCE.rhythm;
  return Math.max(r.fadeMin, 1 - Math.max(0, fear - r.fadeFrom + 1) * r.fadePer);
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
  const c = BALANCE.combat;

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
    b.eGauge = Math.max(-c.stunGauge, b.eGauge - c.stunGauge);
    if (b.attack) {
      b.attack = null;
      nextIntent(b, ctx);
      logs.push({ actor: 'player', text: '견제로 적의 공격을 끊었다' });
    } else logs.push({ actor: 'player', text: '적이 움찔했다' });
  }
  return res;
}

/**
 * 공격 키 (2026-12-15 리듬 전투, 2026-12-18 사용자 변경: 시작 타이밍은 내가 정한다).
 * - 리듬이 멈춰 있으면: 바로 공격이 나가고, 그 순간부터 박자가 시작된다 (다음 노드는 한 박자 뒤).
 * - 리듬 중 노드에 맞추면: 퍼펙트/굿, 콤보 +1, MP 충전.
 * - 박자가 아니어도 공격은 들어간다 (엇박: 아주 약하게, 콤보 끊김, MP 없음). 엇박으로 치면 1초 동안 공격 불가 → 막 누르면 정박보다 훨씬 약하다.
 * - 빈틈(패링 실패) 동안은 공격이 안 나간다.
 */
export function pressAttack(b: Battle, ctx: BattleCtx): StepResult {
  const r = BALANCE.rhythm;
  const res = emptyResult();
  if (b.over || b.recoverT > 0) return res;
  if (b.freezeT > 0) {
    b.combo = 0;
    res.logs.push({ actor: 'player', text: '빈틈이라 손이 안 나간다', judge: 'miss', kind: 'beat' });
    return res;
  }
  b.recoverT = r.recover;
  b.missStreak = 0;
  if (!b.rhythmOn) {
    // 리듬 시작: 이 공격이 첫 박자
    b.rhythmOn = true;
    b.nodes = [];
    b.nextBeat = b.time + b.beat;
    b.combo = 1;
    b.mp = Math.min(r.mpMax, b.mp + r.mpGood);
    strike(b, ctx, res, '공격', r.basicPower, 1, { judge: 'start', kind: 'beat' });
    return res;
  }
  const near = b.nodes.filter((n) => !n.done).sort((x, y) => Math.abs(x.t - b.time) - Math.abs(y.t - b.time))[0];
  const off = near ? Math.abs(near.t - b.time) : Infinity;
  if (!near || off > r.goodWindow) {
    // 엇박 공격: 약하게 들어가고 콤보가 끊긴다. 곧 올 노드를 미리 친 것이면 그 노드도 지나간다
    if (near && off <= r.goodWindow * 2) near.done = true;
    b.combo = 0;
    b.recoverT = r.offbeatLock; // 틀리면 잠깐 공격 불가 (막 누르기 방지)
    strike(b, ctx, res, '엇박 공격', r.basicPower * r.offbeatMult, 1, { judge: 'off', kind: 'beat' });
    return res;
  }
  near.done = true;
  const judge: Judge = off <= r.perfectWindow ? 'perfect' : 'good';
  const power = r.basicPower * (judge === 'perfect' ? r.perfectMult : 1) * comboMult(b.combo);
  b.combo += 1;
  b.mp = Math.min(r.mpMax, b.mp + (judge === 'perfect' ? r.mpPerfect : r.mpGood));
  strike(b, ctx, res, judge === 'perfect' ? '퍼펙트' : '공격', power, 1, { judge, kind: 'beat' });
  return res;
}

function resolveEnemy(b: Battle, atk: EnemyAttack, ctx: BattleCtx, res: StepResult) {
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

/** 시간을 dt초 흘린다 */
export function tick(b: Battle, dt: number, ctx: BattleCtx): StepResult {
  const res = emptyResult();
  if (b.over) return res;
  b.time += dt;
  b.freezeT = Math.max(0, b.freezeT - dt);
  b.staggerT = Math.max(0, b.staggerT - dt);
  b.momentumT = Math.max(0, b.momentumT - dt);

  // 박자: 리듬이 도는 동안 노드를 미리 만들어 두고(오른쪽 끝에서 나타남), 판정 창을 지난 노드는 놓친 것.
  // 손대지 않고 연달아 놓치면 리듬이 멈춘다 → 다시 공격 키를 누르면 그때부터 새로 시작
  const r = BALANCE.rhythm;
  b.recoverT = Math.max(0, b.recoverT - dt);
  while (b.rhythmOn && b.nextBeat <= b.time + r.travelTime) {
    b.nodes.push({ t: b.nextBeat, hidden: ctx.rng() < nodeHideChance(ctx.fear), done: false });
    b.nextBeat += b.beat;
  }
  for (const n of b.nodes) {
    if (!n.done && b.time > n.t + r.goodWindow) {
      n.done = true;
      if (b.combo > 0) res.logs.push({ actor: 'player', text: '박자를 놓쳤다', judge: 'miss', kind: 'beat' });
      b.combo = 0;
      b.missStreak += 1;
      if (b.missStreak >= r.stopAfterMisses) {
        b.rhythmOn = false;
        b.missStreak = 0;
        for (const m of b.nodes) m.done = true;
        res.logs.push({ actor: 'player', text: '리듬이 끊겼다', kind: 'beat' });
      }
    }
  }
  b.nodes = b.nodes.filter((n) => b.time < n.t + 0.4);

  // 적 행동
  if (b.attack) {
    b.attack.t -= dt;
    if (b.attack.t <= 0) {
      const atk = b.attack;
      b.attack = null;
      resolveEnemy(b, atk, ctx, res);
      nextIntent(b, ctx);
      if (b.over) return res;
    }
  } else {
    b.eGauge += enemyRate(b) * dt;
    if (b.eGauge >= 100) {
      b.eGauge = 0;
      const ws = b.e.monster.windups;
      const w = ws[Math.floor(ctx.rng() * ws.length) % ws.length];
      b.attack = { intent: b.intent, hidden: b.intentHidden, t: w, total: w, early: false };
      res.logs.push({ actor: 'enemy', text: b.intentHidden ? '???' : INTENT_LABEL[b.intent], kind: 'windup' });
    }
  }

  return res;
}

/**
 * 패링 키 (박자와 상관없음: 적은 자기 리듬으로 온다).
 * - 성공(맞기 직전 창 안): 피해 0, 반격, 적 게이지 감소, MP 충전, 3초 동안 적 '흐트러짐'(게이지 -30%) + 내 '기세'(피해 +30%).
 *   연속 성공하면 3초가 다시 갱신된다 (중첩 없음).
 * - 실패(창 밖, 공격이 없을 때 포함): 0.6초 빈틈 → 공격이 안 나가고, 그 안에 맞으면 피해 ×1.5.
 */
export function pressParry(b: Battle, ctx: BattleCtx): StepResult {
  const c = BALANCE.combat;
  const res = emptyResult();
  if (b.over) return res;
  if (b.attack && b.attack.t <= parryWindow(ctx.fear)) {
    b.attack = null;
    const d = Math.max(1, Math.round(b.p.atk * c.parryCounter));
    b.eGauge = Math.max(-c.parryEnemyGauge, b.eGauge - c.parryEnemyGauge);
    b.staggerT = c.parryBuffTime;
    b.momentumT = c.parryBuffTime;
    b.mp = Math.min(BALANCE.rhythm.mpMax, b.mp + BALANCE.rhythm.mpParry);
    res.logs.push({ actor: 'player', text: '패링! 반격', damage: d, kind: 'parry' });
    damageEnemy(b, d, null);
    nextIntent(b, ctx);
  } else {
    b.freezeT = c.missFreeze;
    res.logs.push({ actor: 'player', text: '패링 실패! 빈틈', kind: 'miss' });
  }
  return res;
}

/** 무게가 바뀌면(재료를 던지면) 템포를 다시 잰다 */
export function retempo(b: Battle, gaugeMult: number): void {
  b.beat = beatInterval(b.p.speed, gaugeMult);
}

/**
 * 끝까지 돌린다 (밸런스 시뮬레이션용).
 * parryRate: 적 공격을 패링에 성공하는 비율, hitRate: 노드를 맞히는 비율(그중 절반 퍼펙트). MP가 차면 첫 스킬을 쓴다.
 */
export function autoBattle(b: Battle, skills: string[], ctx: BattleCtx, parryRate = 0, hitRate = 0.85): Battle {
  let willParry = false;
  const hitSkill = skills.find((s) => SKILLS[s].kind === 'hit' || SKILLS[s].kind === 'stun');
  while (!b.over && b.time < 600) {
    const had = !!b.attack;
    tick(b, 0.02, ctx);
    if (!had && b.attack) willParry = ctx.rng() < parryRate;
    if (b.attack && willParry && b.attack.t <= parryWindow(ctx.fear) * 0.8) {
      pressParry(b, ctx);
      willParry = false;
    }
    if (!b.rhythmOn && b.freezeT <= 0) pressAttack(b, ctx);
    const n = b.nodes.find((x) => !x.done && Math.abs(x.t - b.time) <= 0.011);
    if (n) {
      if (ctx.rng() < hitRate) {
        const save = b.time;
        b.time = ctx.rng() < 0.5 ? n.t : n.t + BALANCE.rhythm.perfectWindow + 0.01;
        pressAttack(b, ctx);
        b.time = save;
      } else n.done = true;
    }
    if (hitSkill && canUseSkill(b, hitSkill)) useAction(b, { type: 'skill', skill: hitSkill }, ctx);
  }
  return b;
}
