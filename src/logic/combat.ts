import { BALANCE } from '../balance';
import { Stats } from './items';
import { Rng } from './rng';

/**
 * 턴제 전투 (임시 규칙, 기획 스레드에서 확정되면 맞춘다)
 * - 내 차례: 공격 / 방어 / 스킬(강타) 중 하나
 * - 적은 다음 행동을 미리 보여준다 (공격 / 강공격 / 방어)
 * - 기력(SP): 공격·방어로 1씩 모으고, 스킬에 쓴다
 */

/** mult: 정예·보스 배율 (체력·공격에 곱함) */
export function enemyStats(floor: number, mult = 1): Stats {
  const e = BALANCE.enemy;
  const m = mult;
  return {
    hp: Math.round((e.hpBase + e.hpPerFloor * (floor - 1)) * m),
    atk: Math.round((e.atkBase + e.atkPerFloor * (floor - 1)) * m * 10) / 10,
    def: Math.round(e.defPerFloor * (floor - 1) * 10) / 10,
    speed: e.speedBase + e.speedPerFloor * (floor - 1),
  };
}

/** 방어는 비율로 줄인다: 방어 10이면 피해 절반 (balance.ts defenseHalf) */
export function damage(atk: number, def: number): number {
  const k = BALANCE.defenseHalf;
  return Math.max(1, Math.round((atk * k) / (k + Math.max(0, def))));
}

export type Action = 'attack' | 'guard' | 'skill';
export type IntentKind = 'attack' | 'heavy' | 'guard';

export interface Intent {
  kind: IntentKind;
  /** 예상 피해 (내 방어 반영 전) */
  power: number;
}

export interface Combatant extends Stats {
  maxHp: number;
}

export interface Battle {
  p: Combatant;
  e: Combatant;
  sp: number;
  intent: Intent;
  turn: number;
  over: null | 'win' | 'lose';
}

export interface TurnLog {
  actor: 'player' | 'enemy';
  text: string;
  damage?: number;
}

export const ACTION_LABEL: Record<Action, string> = {
  attack: '공격',
  guard: '방어',
  skill: '강타',
};

export const INTENT_LABEL: Record<IntentKind, string> = {
  attack: '공격',
  heavy: '강공격!',
  guard: '방어 태세',
};

export function rollIntent(rng: Rng, e: Stats): Intent {
  const c = BALANCE.combat;
  const w = c.intentWeights;
  const total = w.attack + w.heavy + w.guard;
  let r = rng() * total;
  const kind: IntentKind = (r -= w.attack) < 0 ? 'attack' : (r -= w.heavy) < 0 ? 'heavy' : 'guard';
  const power = kind === 'attack' ? e.atk : kind === 'heavy' ? e.atk * c.heavyMult : 0;
  return { kind, power: Math.round(power * 10) / 10 };
}

export function startBattle(ps: Stats, currentHp: number, es: Stats, rng: Rng): Battle {
  return {
    p: { ...ps, maxHp: ps.hp, hp: currentHp },
    e: { ...es, maxHp: es.hp },
    sp: BALANCE.combat.startSp,
    intent: rollIntent(rng, es),
    turn: 1,
    over: null,
  };
}

export function canUse(b: Battle, a: Action): boolean {
  return a !== 'skill' || b.sp >= BALANCE.combat.skillCost;
}

/** 속도가 1보다 높으면 공격할 때 두 번 때릴 확률이 생긴다 */
export function doubleHitChance(speed: number): number {
  return Math.min(BALANCE.combat.maxDoubleHit, Math.max(0, (speed - 1) * BALANCE.combat.doubleHitPerSpeed));
}

/** 한 턴 진행: 내 행동 → (적이 살아 있으면) 적이 예고한 행동 → 다음 예고 */
export function playTurn(b: Battle, action: Action, rng: Rng): TurnLog[] {
  if (b.over || !canUse(b, action)) return [];
  const c = BALANCE.combat;
  const log: TurnLog[] = [];
  const enemyGuarding = b.intent.kind === 'guard';
  const guardMult = enemyGuarding ? c.enemyGuardMult : 1;

  const hit = (mult: number, ignoreGuard = false) => {
    const d = Math.max(1, Math.round(damage(b.p.atk * mult, b.e.def) * (ignoreGuard ? 1 : guardMult)));
    b.e.hp = Math.max(0, b.e.hp - d);
    return d;
  };

  if (action === 'attack') {
    const d = hit(1);
    log.push({ actor: 'player', text: enemyGuarding ? '공격 (적이 막음)' : '공격', damage: d });
    if (b.e.hp > 0 && rng() < doubleHitChance(b.p.speed)) {
      log.push({ actor: 'player', text: '연속 공격!', damage: hit(1) });
    }
    b.sp = Math.min(c.maxSp, b.sp + 1);
  } else if (action === 'guard') {
    log.push({ actor: 'player', text: '방어' });
    b.sp = Math.min(c.maxSp, b.sp + 1);
  } else {
    b.sp -= c.skillCost;
    log.push({ actor: 'player', text: '강타! (방어 무시)', damage: hit(c.skillMult, true) });
  }

  if (b.e.hp <= 0) {
    b.over = 'win';
    return log;
  }

  if (b.intent.kind !== 'guard') {
    let d = damage(b.intent.power, b.p.def);
    if (action === 'guard') d = Math.max(0, Math.round(d * c.playerGuardMult));
    b.p.hp = Math.max(0, b.p.hp - d);
    log.push({ actor: 'enemy', text: b.intent.kind === 'heavy' ? '강공격' : '공격', damage: d });
  } else {
    log.push({ actor: 'enemy', text: '방어 태세' });
  }

  if (b.p.hp <= 0) {
    b.over = 'lose';
    return log;
  }
  b.intent = rollIntent(rng, b.e);
  b.turn += 1;
  return log;
}

/** 간단한 AI로 끝까지 돌린다 (밸런스 시뮬레이션용) */
export function autoBattle(b: Battle, rng: Rng): Battle {
  while (!b.over && b.turn < 200) {
    const a: Action =
      b.intent.kind === 'heavy' ? 'guard' : canUse(b, 'skill') && b.intent.kind !== 'guard' ? 'skill' : b.intent.kind === 'guard' && b.sp < BALANCE.combat.maxSp ? 'guard' : 'attack';
    playTurn(b, a, rng);
  }
  return b;
}
