import { BALANCE } from '../balance';
import { Item, PartEffect, Skill, SKILLS, Stats } from './items';
import { IntentKind, Monster, Part, Reaction, enemyBaseStats } from './monsters';
import { Rng } from './rng';

/**
 * 턴제 전투 (GAME_PLAN 5-3): 용사 혼자 vs 적 1마리 (프로토타입).
 * - 턴 순서 = 속도. 무거우면 느려져 적보다 늦게 움직인다.
 * - 기술은 장비에서 나온다. 공통 '방어'는 없다.
 * - 공격할 때 부위를 고른다. 약점 2배, 단단한 곳 0.5배, 부위 효과.
 * - 적의 다음 행동(공격 / 공포 공격 / 낙하산 찢기)이 미리 보인다.
 * - 짐 던지기: 금화나 장비를 던져 큰 피해.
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
  blindTurns: number;
  slowed: boolean;
  weakened: boolean;
}

export interface Battle {
  floor: number;
  p: Stats & { maxHp: number };
  e: Enemy;
  intent: IntentKind;
  turn: number;
  cooldowns: Record<string, number>;
  usesLeft: Record<string, number>;
  smoke: boolean;
  enemySkip: boolean;
  over: null | 'win' | 'lose';
}

export type PlayerAction =
  | { type: 'skill'; skill: string; part?: string }
  | { type: 'throwGold' }
  | { type: 'throwGear'; item: Item };

export interface TurnLog {
  actor: 'player' | 'enemy';
  text: string;
  damage?: number;
  part?: string;
  reaction?: Reaction;
}

export interface RoundResult {
  logs: TurnLog[];
  fearDelta: number;
  canopyDelta: number;
  /** 처음 때려 본 부위 (도감에 기록) */
  discovered: { part: string; reaction: Reaction }[];
  playerFirst: boolean;
}

export interface BattleCtx {
  rng: Rng;
  fear: number;
  /** 도감에 기록된 이 몬스터의 부위 반응 */
  known: Record<string, Reaction>;
}

export function startBattle(
  ps: Stats,
  currentHp: number,
  monster: Monster,
  floor: number,
  elite: boolean,
  skills: string[],
  rng: Rng,
): Battle {
  const es = enemyBaseStats(floor, monster, elite);
  const usesLeft: Record<string, number> = {};
  for (const s of skills) if (SKILLS[s].uses) usesLeft[s] = SKILLS[s].uses!;
  return {
    floor,
    p: { ...ps, maxHp: ps.hp, hp: currentHp },
    e: {
      ...es,
      monster,
      name: `${elite ? '정예 ' : ''}${monster.name}`,
      maxHp: es.hp,
      elite,
      blindTurns: 0,
      slowed: false,
      weakened: false,
    },
    intent: rollIntent(rng, monster),
    turn: 1,
    cooldowns: {},
    usesLeft,
    smoke: false,
    enemySkip: false,
    over: null,
  };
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

export function enemySpeed(b: Battle): number {
  return Math.max(1, b.e.speed - (b.e.slowed ? BALANCE.combat.slowAmount : 0));
}

export function playerGoesFirst(b: Battle): boolean {
  return b.p.speed >= enemySpeed(b);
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

/** 적의 예상 피해 (내 방어 반영) */
export function intentDamage(b: Battle): number {
  const c = BALANCE.combat;
  if (b.intent === 'tear') return 0;
  const mult = (b.e.weakened ? c.weakenMult : 1) * (b.intent === 'fear' ? c.fearAttackMult : 1);
  return Math.max(1, Math.round(b.e.atk * mult - b.p.def));
}

export function knowsWeakness(known: Record<string, Reaction>, m: Monster): boolean {
  return m.parts.some((p) => p.reaction === 'weak' && known[p.id] === 'weak');
}

export function throwGoldDamage(floor: number): number {
  const c = BALANCE.combat;
  return c.throwGoldDamageBase + c.throwGoldDamagePerFloor * floor;
}

export function throwGearDamage(item: Item): number {
  return Math.max(5, item.weight * BALANCE.combat.throwGearDamagePerKg);
}

function applyEffect(b: Battle, effect: PartEffect | undefined, logs: TurnLog[]) {
  const c = BALANCE.combat;
  if (effect === 'blind') {
    b.e.blindTurns = c.blindTurns;
    logs.push({ actor: 'player', text: '눈을 맞혔다! 적이 잘 못 본다' });
  } else if (effect === 'slow' && !b.e.slowed) {
    b.e.slowed = true;
    logs.push({ actor: 'player', text: `적이 느려졌다 (속도 -${c.slowAmount})` });
  } else if (effect === 'weaken' && !b.e.weakened) {
    b.e.weakened = true;
    logs.push({ actor: 'player', text: '적의 힘이 빠졌다' });
  }
}

function playerAct(b: Battle, action: PlayerAction, ctx: BattleCtx, res: RoundResult) {
  const logs = res.logs;
  const hitPart = (part: Part, power: number, ignoreDef: boolean, label: string) => {
    const mult = BALANCE.combat.reactionMult[part.reaction];
    const d = Math.max(1, Math.round(b.p.atk * power * mult - (ignoreDef ? 0 : b.e.def)));
    b.e.hp = Math.max(0, b.e.hp - d);
    logs.push({ actor: 'player', text: `${label} → ${part.name}`, damage: d, part: part.id, reaction: part.reaction });
    if (!(part.id in ctx.known) && !res.discovered.some((x) => x.part === part.id)) {
      res.discovered.push({ part: part.id, reaction: part.reaction });
    }
    return part.reaction;
  };

  if (action.type === 'throwGold') {
    const d = throwGoldDamage(b.floor);
    b.e.hp = Math.max(0, b.e.hp - d);
    logs.push({ actor: 'player', text: `금화 ${BALANCE.combat.throwGoldAmount}개를 던졌다`, damage: d });
    return;
  }
  if (action.type === 'throwGear') {
    const d = throwGearDamage(action.item);
    b.e.hp = Math.max(0, b.e.hp - d);
    logs.push({ actor: 'player', text: `${action.item.name}을(를) 던졌다`, damage: d });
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
  const target = parts.find((p) => p.id === action.part) ?? parts[0];
  let weakHit = false;
  for (let i = 0; i < (sk.hits ?? 1) && b.e.hp > 0; i++) {
    if (hitPart(target, sk.power ?? 1, !!sk.ignoreDef, sk.name) === 'weak') weakHit = true;
    applyEffect(b, sk.forceEffect ?? target.effect, logs);
  }
  if (weakHit) res.fearDelta -= BALANCE.fear.weakHitReduce;
  if (sk.kind === 'stun') {
    b.enemySkip = true;
    logs.push({ actor: 'player', text: '적이 움찔했다' });
  }
}

function enemyAct(b: Battle, ctx: BattleCtx, res: RoundResult) {
  const c = BALANCE.combat;
  const logs = res.logs;
  if (b.enemySkip) {
    b.enemySkip = false;
    logs.push({ actor: 'enemy', text: '견제당해 아무것도 못 했다' });
    return;
  }
  if (b.smoke) {
    b.smoke = false;
    logs.push({ actor: 'enemy', text: `${INTENT_LABEL[b.intent]} → 연막으로 피했다` });
    return;
  }
  if (b.e.blindTurns > 0 && ctx.rng() < c.blindMiss) {
    logs.push({ actor: 'enemy', text: `${INTENT_LABEL[b.intent]} → 빗나갔다` });
    return;
  }
  if (b.intent === 'tear') {
    res.canopyDelta -= 1;
    logs.push({ actor: 'enemy', text: '낙하산을 찢었다! (내구도 -1)' });
    return;
  }
  const d = intentDamage(b);
  b.p.hp = Math.max(0, b.p.hp - d);
  if (b.intent === 'fear') {
    const gain = knowsWeakness(ctx.known, b.e.monster) ? Math.ceil(c.fearAttackGain / 2) : c.fearAttackGain;
    res.fearDelta += gain;
    logs.push({ actor: 'enemy', text: `공포 공격 (공포 +${gain})`, damage: d });
  } else {
    logs.push({ actor: 'enemy', text: '공격', damage: d });
  }
}

/** 한 라운드: 속도가 빠른 쪽부터 행동 → 다음 의도 */
export function playRound(b: Battle, action: PlayerAction, ctx: BattleCtx): RoundResult {
  const res: RoundResult = { logs: [], fearDelta: 0, canopyDelta: 0, discovered: [], playerFirst: playerGoesFirst(b) };
  if (b.over) return res;
  if (action.type === 'skill' && !canUseSkill(b, action.skill)) return res;

  const order = res.playerFirst ? ['player', 'enemy'] : ['enemy', 'player'];
  for (const who of order) {
    if (who === 'player') playerAct(b, action, ctx, res);
    else enemyAct(b, ctx, res);
    if (b.e.hp <= 0) {
      b.over = 'win';
      return res;
    }
    if (b.p.hp <= 0) {
      b.over = 'lose';
      return res;
    }
  }
  for (const k of Object.keys(b.cooldowns)) b.cooldowns[k] = Math.max(0, b.cooldowns[k] - 1);
  if (b.e.blindTurns > 0) b.e.blindTurns -= 1;
  b.intent = rollIntent(ctx.rng, b.e.monster);
  b.turn += 1;
  return res;
}

/** 간단한 AI로 끝까지 돌린다 (밸런스 시뮬레이션용): 첫 기술로 약점(알면) 또는 몸통을 친다 */
export function autoBattle(b: Battle, skills: string[], ctx: BattleCtx): Battle {
  const weak = b.e.monster.parts.find((p) => p.reaction === 'weak')!;
  while (!b.over && b.turn < 100) {
    const sk = skills.find((s) => SKILLS[s].kind === 'hit' && canUseSkill(b, s)) ?? 'punch';
    const r = playRound(b, { type: 'skill', skill: sk, part: weak.id }, ctx);
    ctx.fear = Math.max(0, Math.min(10, ctx.fear + r.fearDelta));
  }
  return b;
}
