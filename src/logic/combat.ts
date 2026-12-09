import { BALANCE } from '../balance';
import { Stats } from './items';

export interface Fighter extends Stats {
  maxHp: number;
  /** 다음 공격까지 남은 시간 (초) */
  cooldown: number;
}

export interface HitEvent {
  attacker: 'player' | 'enemy';
  damage: number;
}

export function makeFighter(s: Stats, currentHp = s.hp): Fighter {
  return { ...s, maxHp: s.hp, hp: currentHp, cooldown: 1 / Math.max(0.1, s.speed) };
}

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

/**
 * 전투를 dt초만큼 진행한다. 두 Fighter를 직접 바꾸고, 일어난 공격을 돌려준다.
 * (웹으로 치면 requestAnimationFrame마다 부르는 순수 상태 업데이트)
 */
export function stepCombat(p: Fighter, e: Fighter, dt: number): HitEvent[] {
  const events: HitEvent[] = [];
  let remaining = dt;
  // 큰 dt에서도 공격 순서가 정확하도록 잘게 나눠 진행
  while (remaining > 0 && p.hp > 0 && e.hp > 0) {
    const step = Math.min(remaining, p.cooldown, e.cooldown);
    remaining -= step;
    p.cooldown -= step;
    e.cooldown -= step;
    if (p.cooldown <= 1e-9) {
      const d = damage(p.atk, e.def);
      e.hp = Math.max(0, e.hp - d);
      p.cooldown += 1 / Math.max(0.1, p.speed);
      events.push({ attacker: 'player', damage: d });
      if (e.hp <= 0) break;
    }
    if (e.cooldown <= 1e-9) {
      const d = damage(e.atk, p.def);
      p.hp = Math.max(0, p.hp - d);
      e.cooldown += 1 / Math.max(0.1, e.speed);
      events.push({ attacker: 'enemy', damage: d });
    }
  }
  return events;
}

/** 끝날 때까지 한 번에 돌린다 (밸런스 시뮬레이션용) */
export function simulateCombat(p: Fighter, e: Fighter): { win: boolean; seconds: number } {
  let t = 0;
  while (p.hp > 0 && e.hp > 0 && t < 600) {
    stepCombat(p, e, 0.05);
    t += 0.05;
  }
  return { win: p.hp > 0, seconds: t };
}
