import { BALANCE } from '../balance';
import { PartEffect, Skill, SKILLS, Stats } from './items';
import { MATERIALS, MatId } from './materials';
import { IntentKind, Monster, Part, Reaction, enemyBaseStats } from './monsters';
import { Rng } from './rng';

/**
 * 게이지 전투 (GAME_PLAN 5-3, 2026-12-11): 용사 혼자 vs 적 1마리.
 * - 용사와 적 모두 게이지가 차면 행동한다. 게이지 속도 = 속도 (무게 5kg마다 -10%).
 * - 용사도 자동 공격 (2026-12-11 사용자 변경). 단축키로 행동을 예약하면 다음 게이지 때 그게 나간다.
 *   예약할 수 있는 것: 기술 / 도감 보기 / 재료 던지기 / 소모품. 시간은 멈추지 않는다.
 * - 때리는 부위는 무작위: 약점을 모르면 균등, 도감에 약점이 있으면 약점 60%, 도감 보기를 쓰면 80%.
 * - 적 공격은 준비 모션(몬스터마다 다른 모션·속도) 뒤에 들어온다. 화면에 타이밍 표시는 없다. 맞기 직전에 패링 키 → 피해 0, 반격, 적 게이지 감소.
 *   너무 일찍 누르면 빈틈(피해 증가). 내 공격이 나가는 중에 누르면 공격을 취소하고 패링
 *   (취소한 공격은 사라지고, 패링에 성공하면 게이지 절반을 돌려받는다).
 * - 지능 높은 적(정예·보스 등)은 같은 부위를 연달아 노리면 막고 반격한다.
 * - 공포가 높으면 패링 창이 좁아지고, 적 의도가 ???로 가려진다.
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
  pGauge: number;
  eGauge: number;
  pRate: number;
  /** 다음 적 공격 (머리 위에 보이는 의도) */
  intent: IntentKind;
  intentHidden: boolean;
  /** 예약한 행동 (다음 게이지 때 나감). 없으면 기본 공격 */
  queued: PlayerAction | null;
  /** 기본 공격에 쓰는 기술 (무기 기술 순서대로, 쿨다운이면 다음 것) */
  autoSkills: string[];
  pending: { action: PlayerAction; t: number } | null;
  attack: EnemyAttack | null;
  /** 패링 실패: 내 게이지가 멈춘 남은 시간, 이 시간 안에 맞으면 피해 ×1.5 (빈틈) */
  freezeT: number;
  /** 패링 성공: 적 '흐트러짐'(게이지 느려짐), 내 '기세'(게이지 빨라짐) 남은 시간 */
  staggerT: number;
  momentumT: number;
  cooldowns: Record<string, number>;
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
  kind?: 'parry' | 'miss' | 'enemyParry' | 'windup' | 'cancel' | 'swing';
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
  /** 무게 → 게이지 배율 */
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
    pGauge: 0,
    eGauge: 0,
    pRate: ps.speed * BALANCE.combat.gaugePerSpeed * ctx.gaugeMult,
    intent: 'attack',
    intentHidden: false,
    queued: null,
    autoSkills: skills.filter((s) => SKILLS[s].kind === 'hit'),
    pending: null,
    attack: null,
    freezeT: 0,
    staggerT: 0,
    momentumT: 0,
    cooldowns: {},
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

export function canUseSkill(b: Battle, id: string): boolean {
  if ((b.cooldowns[id] ?? 0) > 0) return false;
  if (id in b.usesLeft && b.usesLeft[id] <= 0) return false;
  return true;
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

/** 행동 예약 (같은 것을 다시 누르면 취소). 시간은 멈추지 않는다 */
export function queueAction(b: Battle, action: PlayerAction | null): void {
  if (b.over) return;
  const same = action && b.queued && JSON.stringify(action) === JSON.stringify(b.queued);
  b.queued = same ? null : action;
}

/** 다음에 나갈 행동: 예약(쓸 수 있으면) → 기본 공격 */
export function nextAction(b: Battle): PlayerAction {
  const q = b.queued;
  if (q && (q.type !== 'skill' || canUseSkill(b, q.skill))) return q;
  const auto = b.autoSkills.find((s) => canUseSkill(b, s)) ?? 'punch';
  return { type: 'skill', skill: auto };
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

function resolvePlayer(b: Battle, action: PlayerAction, ctx: BattleCtx, res: StepResult) {
  const logs = res.logs;
  const c = BALANCE.combat;
  for (const k of Object.keys(b.cooldowns)) b.cooldowns[k] = Math.max(0, b.cooldowns[k] - 1);

  if (action.type === 'look') {
    b.revealed = true;
    logs.push({ actor: 'player', text: '도감을 펼쳐 기록을 떠올렸다' });
    return;
  }
  if (action.type === 'throw') {
    const d = throwDamage(action.mat, b.floor);
    res.used.push({ mat: action.mat });
    logs.push({ actor: 'player', text: `${MATERIALS[action.mat].name}을(를) 던졌다`, damage: d });
    damageEnemy(b, d, null);
    return;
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
    return;
  }

  const sk: Skill = SKILLS[action.skill];
  if (sk.cooldown) b.cooldowns[sk.id] = sk.cooldown + 1;
  if (sk.id in b.usesLeft) b.usesLeft[sk.id] -= 1;

  if (sk.kind === 'heal') {
    const h = Math.round(b.p.maxHp * (sk.power ?? 0));
    b.p.hp = Math.min(b.p.maxHp, b.p.hp + h);
    logs.push({ actor: 'player', text: `${sk.name}: 체력 +${h}` });
    return;
  }
  if (sk.kind === 'calm') {
    res.fearDelta -= sk.power ?? 0;
    logs.push({ actor: 'player', text: `${sk.name}: 공포 -${sk.power}` });
    return;
  }
  if (sk.kind === 'smoke') {
    b.smoke = true;
    logs.push({ actor: 'player', text: '연막을 피웠다' });
    return;
  }

  // 부위 공격 (hit, stun)
  const parts = b.e.monster.parts;
  const target: Part = parts.length ? pickPart(b, ctx) : parts[0];
  const streak = b.lastPart === target.id ? b.sameStreak + 1 : 1;
  if (b.e.smart && streak >= BALANCE.combat.enemyParryStreak) {
    // 지능 높은 적: 같은 부위 연타를 읽고 막는다
    const d = Math.max(1, Math.round(b.e.atk * c.enemyParryCounter - b.p.def));
    b.lastPart = null;
    b.sameStreak = 0;
    logs.push({ actor: 'enemy', text: `${target.name}을(를) 또 노리자 막고 반격했다!`, damage: d, kind: 'enemyParry' });
    damagePlayer(b, d);
    return;
  }
  b.lastPart = target.id;
  b.sameStreak = streak;
  let weakHit = false;
  for (let i = 0; i < (sk.hits ?? 1) && !b.over; i++) {
    const mult = c.reactionMult[target.reaction];
    const d = Math.max(1, Math.round(b.p.atk * (sk.power ?? 1) * mult - (sk.ignoreDef ? 0 : b.e.def)));
    logs.push({ actor: 'player', text: `${sk.name} → ${target.name}`, damage: d, part: target.id, reaction: target.reaction });
    if (!(target.id in ctx.known) && !res.discovered.some((x) => x.part === target.id)) {
      res.discovered.push({ part: target.id, reaction: target.reaction });
    }
    b.seen[target.id] = target.reaction;
    if (target.reaction === 'weak') weakHit = true;
    damageEnemy(b, d, target.id);
    if (!b.over) applyEffect(b, sk.forceEffect ?? target.effect, logs);
  }
  if (weakHit) res.fearDelta -= BALANCE.fear.weakHitReduce;
  if (sk.kind === 'stun' && !b.over) {
    b.eGauge = Math.max(-c.stunGauge, b.eGauge - c.stunGauge);
    if (b.attack) {
      b.attack = null;
      nextIntent(b, ctx);
      logs.push({ actor: 'player', text: '견제로 적의 공격을 끊었다' });
    } else logs.push({ actor: 'player', text: '적이 움찔했다' });
  }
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

/** 시간을 dt초 흘린다. 행동을 고르는 중이면 아무것도 안 한다 */
export function tick(b: Battle, dt: number, ctx: BattleCtx): StepResult {
  const res = emptyResult();
  if (b.over) return res;
  b.time += dt;
  b.freezeT = Math.max(0, b.freezeT - dt);
  b.staggerT = Math.max(0, b.staggerT - dt);
  b.momentumT = Math.max(0, b.momentumT - dt);

  // 내 행동
  if (b.pending) {
    b.pending.t -= dt;
    if (b.pending.t <= 0) {
      const act = b.pending.action;
      b.pending = null;
      b.pGauge = 0;
      resolvePlayer(b, act, ctx, res);
      if (b.over) return res;
    }
  } else {
    b.pGauge = Math.min(100, b.pGauge + playerRate(b) * dt);
    if (b.pGauge >= 100) {
      // 게이지가 차면 자동으로 공격 (예약한 행동이 있으면 그것)
      const action = nextAction(b);
      if (b.queued === action) b.queued = null;
      b.pending = { action, t: action.type === 'look' ? 0.15 : BALANCE.combat.actionTime };
      if (action.type === 'skill' && SKILLS[action.skill].kind === 'hit') res.logs.push({ actor: 'player', text: '', kind: 'swing' });
    }
  }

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
 * 패링 키.
 * - 성공(맞기 직전 창 안): 피해 0, 반격, 적 게이지 감소, 3초 동안 적 '흐트러짐'(게이지 -30%) + 내 '기세'(게이지 +30%).
 *   연속 성공하면 3초가 다시 갱신된다 (중첩 없음).
 * - 실패(창 밖, 공격이 없을 때 포함): 내 게이지가 0.6초 멈추고, 그 안에 맞으면 피해 ×1.5. 연타하면 계속 멈춘다.
 * - 내 공격이 나가는 중에 적 공격이 오고 있으면 공격을 취소하고 패링한다 (성공하면 게이지 절반 회복).
 */
export function pressParry(b: Battle, ctx: BattleCtx): StepResult {
  const c = BALANCE.combat;
  const res = emptyResult();
  if (b.over) return res;
  const canceled = !!b.pending && !!b.attack;
  if (canceled) {
    // 공격을 취소하고 패링: 취소한 공격은 사라지고 게이지는 쓴 것으로 친다
    b.pending = null;
    b.pGauge = 0;
    res.logs.push({ actor: 'player', text: '공격을 멈추고 막는다', kind: 'cancel' });
  }
  if (b.attack && b.attack.t <= parryWindow(ctx.fear)) {
    b.attack = null;
    const d = Math.max(1, Math.round(b.p.atk * c.parryCounter));
    b.eGauge = Math.max(-c.parryEnemyGauge, b.eGauge - c.parryEnemyGauge);
    if (canceled) b.pGauge = c.parryRefund;
    b.staggerT = c.parryBuffTime;
    b.momentumT = c.parryBuffTime;
    res.logs.push({ actor: 'player', text: canceled ? '패링! 반격 (게이지 절반 회복)' : '패링! 반격', damage: d, kind: 'parry' });
    damageEnemy(b, d, null);
    nextIntent(b, ctx);
  } else {
    b.freezeT = c.missFreeze;
    res.logs.push({ actor: 'player', text: '패링 실패! 빈틈', kind: 'miss' });
  }
  return res;
}

/** 내 게이지 속도: 기세 +30%, 패링 실패로 멈춤 */
export function playerRate(b: Battle): number {
  if (b.freezeT > 0) return 0;
  return b.pRate * (b.momentumT > 0 ? 1 + BALANCE.combat.momentumBoost : 1);
}

/**
 * 끝까지 돌린다 (밸런스 시뮬레이션용). 자동 공격 그대로, 예약 없음.
 * parryRate: 적 공격을 패링에 성공하는 비율 (0이면 패링 안 함)
 */
export function autoBattle(b: Battle, _skills: string[], ctx: BattleCtx, parryRate = 0): Battle {
  let willParry = false;
  while (!b.over && b.time < 600) {
    const had = !!b.attack;
    tick(b, 0.05, ctx);
    if (!had && b.attack) willParry = ctx.rng() < parryRate;
    if (b.attack && willParry && b.attack.t <= parryWindow(ctx.fear) * 0.8) {
      pressParry(b, ctx);
      willParry = false;
    }
  }
  return b;
}
