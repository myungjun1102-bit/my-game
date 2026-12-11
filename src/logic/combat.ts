import { BALANCE } from '../balance';
import { PartEffect, Skill, SKILLS, Stats } from './items';
import { MATERIALS, MatId } from './materials';
import { IntentKind, Monster, Part, Reaction, enemyBaseStats } from './monsters';
import { Rng } from './rng';

/**
 * 게이지 전투 (GAME_PLAN 5-3, 2026-12-11): 용사 혼자 vs 적 1마리.
 * - 용사와 적 모두 게이지가 차면 행동한다. 게이지 속도 = 속도 (무게 5kg마다 -10%).
 * - 내 게이지가 차서 행동을 고르는 동안에는 모든 게이지가 멈춘다.
 * - 행동: 부위 공격(장비 기술) / 도감 보기 / 재료 던지기 / 소모품.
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
  | { type: 'skill'; skill: string; part?: string }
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
  /** 너무 일찍 패링을 눌렀다 (빈틈) */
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
  /** 행동 고르는 중이면 true: 모든 게이지가 멈춤 */
  choosing: boolean;
  pending: { action: PlayerAction; t: number } | null;
  attack: EnemyAttack | null;
  parryLock: number;
  cooldowns: Record<string, number>;
  usesLeft: Record<string, number>;
  smoke: boolean;
  /** 도감 보기를 썼다 → 기록된 부위 반응이 보인다 */
  revealed: boolean;
  /** 이번 전투에서 때려 본 부위 */
  seen: Record<string, Reaction>;
  lastPart: string | null;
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
  kind?: 'parry' | 'early' | 'enemyParry' | 'windup' | 'whiff' | 'cancel';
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
    choosing: false,
    pending: null,
    attack: null,
    parryLock: 0,
    cooldowns: {},
    usesLeft,
    smoke: false,
    revealed: false,
    seen: {},
    lastPart: null,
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
  return b.e.speed * BALANCE.combat.gaugePerSpeed * (b.e.slowed ? BALANCE.combat.slowMult : 1);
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

/** 행동 고르기 → 행동이 나가기 시작한다 (actionTime 뒤에 맞음). 고른 뒤 게이지가 다시 흐른다 */
export function chooseAction(b: Battle, action: PlayerAction): boolean {
  if (!b.choosing || b.over) return false;
  if (action.type === 'skill' && !canUseSkill(b, action.skill)) return false;
  b.choosing = false;
  b.pending = { action, t: action.type === 'look' ? 0.15 : BALANCE.combat.actionTime };
  return true;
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
  const target: Part = parts.find((p) => p.id === action.part) ?? parts[0];
  if (b.e.smart && b.lastPart === target.id) {
    // 지능 높은 적: 같은 부위 연타를 읽고 막는다
    const d = Math.max(1, Math.round(b.e.atk * c.enemyParryCounter - b.p.def));
    b.lastPart = null;
    logs.push({ actor: 'enemy', text: `${target.name}을(를) 또 노리자 막고 반격했다!`, damage: d, kind: 'enemyParry' });
    damagePlayer(b, d);
    return;
  }
  b.lastPart = target.id;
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
  const d = Math.round(intentDamage(b, atk.intent) * (atk.early ? c.earlyMult : 1));
  const tag = atk.early ? ' (빈틈!)' : '';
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
  if (b.over || b.choosing) return res;
  b.time += dt;
  b.parryLock = Math.max(0, b.parryLock - dt);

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
    b.pGauge = Math.min(100, b.pGauge + b.pRate * dt);
  }

  // 적 행동
  if (b.attack) {
    b.attack.t -= dt;
    if (b.attack.t <= 0) {
      const atk = b.attack;
      b.attack = null;
      b.parryLock = 0;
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

  // 내 게이지가 찼고, 적 공격이 오는 중이 아니면 → 행동 고르기 (모든 게이지 멈춤)
  if (!b.pending && !b.attack && b.pGauge >= 100) b.choosing = true;
  return res;
}

/** 패링 키. 공격이 오는 중이 아니면 헛손질(잠깐 못 누름) */
export function pressParry(b: Battle, ctx: BattleCtx): StepResult {
  const c = BALANCE.combat;
  const res = emptyResult();
  if (b.over || b.choosing || b.parryLock > 0) return res;
  if (!b.attack) {
    b.parryLock = c.whiffLock;
    res.logs.push({ actor: 'player', text: '헛손질', kind: 'whiff' });
    return res;
  }
  const canceled = !!b.pending;
  if (canceled) {
    // 공격을 취소하고 패링: 취소한 공격은 사라지고 게이지는 쓴 것으로 친다
    b.pending = null;
    b.pGauge = 0;
    res.logs.push({ actor: 'player', text: '공격을 멈추고 막는다', kind: 'cancel' });
  }
  if (b.attack.t <= parryWindow(ctx.fear)) {
    b.attack = null;
    b.parryLock = 0;
    const d = Math.max(1, Math.round(b.p.atk * c.parryCounter));
    b.eGauge = Math.max(-c.parryEnemyGauge, b.eGauge - c.parryEnemyGauge);
    if (canceled) b.pGauge = c.parryRefund;
    res.logs.push({ actor: 'player', text: canceled ? '패링! 반격 (게이지 절반 회복)' : '패링! 반격', damage: d, kind: 'parry' });
    damageEnemy(b, d, null);
    nextIntent(b, ctx);
  } else {
    b.attack.early = true;
    b.parryLock = b.attack.t;
    res.logs.push({ actor: 'player', text: '너무 일찍! 빈틈이 생겼다', kind: 'early' });
  }
  return res;
}

/**
 * 간단한 AI로 끝까지 돌린다 (밸런스 시뮬레이션용).
 * 약점을 알고 있다고 치고, 지능 높은 적이면 약점과 다른 부위를 번갈아 친다.
 * parryRate: 적 공격을 패링에 성공하는 비율 (0이면 패링 안 함)
 */
export function autoBattle(b: Battle, skills: string[], ctx: BattleCtx, parryRate = 0): Battle {
  const weak = b.e.monster.parts.find((p) => p.reaction === 'weak')!;
  const other = b.e.monster.parts.find((p) => p.reaction === 'normal') ?? weak;
  let willParry = false;
  while (!b.over && b.time < 600) {
    if (b.choosing) {
      const sk = skills.find((s) => SKILLS[s].kind === 'hit' && canUseSkill(b, s)) ?? skills.find((s) => canUseSkill(b, s)) ?? 'punch';
      const part = b.e.smart && b.lastPart === weak.id ? other.id : weak.id;
      chooseAction(b, { type: 'skill', skill: sk, part });
    }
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
