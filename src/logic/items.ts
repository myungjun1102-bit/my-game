import { BALANCE } from '../balance';
import { Rng, pick } from './rng';

export type Slot = 'weapon' | 'armor' | 'charm';

export const SLOT_LABEL: Record<Slot, string> = {
  weapon: '무기',
  armor: '방어구',
  charm: '장신구',
};

export interface Stats {
  hp: number;
  atk: number;
  def: number;
  speed: number;
}

export interface Item extends Stats {
  name: string;
  slot: Slot;
  weight: number;
  /** 탈출에 성공하면 이만큼 골드로 바꿔 준다 */
  value: number;
}

interface Template extends Partial<Stats> {
  name: string;
  slot: Slot;
  weight: number;
}

/**
 * 기본 장비 목록. 강할수록 무겁다.
 * 능력치는 얻은 층에 따라 커지고, 무게는 그대로다.
 */
export const ITEM_TEMPLATES: readonly Template[] = [
  { name: '단검', slot: 'weapon', atk: 3, speed: 0.45, weight: 1 },
  { name: '장검', slot: 'weapon', atk: 6, weight: 3 },
  { name: '대검', slot: 'weapon', atk: 11, speed: -0.2, weight: 7 },
  { name: '가죽 갑옷', slot: 'armor', def: 2, hp: 14, weight: 1 },
  { name: '사슬 갑옷', slot: 'armor', def: 3, hp: 18, weight: 4 },
  { name: '판금 갑옷', slot: 'armor', def: 5, hp: 35, weight: 9 },
  { name: '깃털 부적', slot: 'charm', atk: 1, speed: 0.3, weight: 0 },
  { name: '피의 반지', slot: 'charm', atk: 3, hp: 10, weight: 1 },
  { name: '철 방패', slot: 'charm', def: 3, hp: 10, weight: 5 },
];

export function makeItem(t: Template, floor: number): Item {
  const mult = 1 + (floor - 1) * BALANCE.loot.itemScalePerFloor;
  const r = (v: number | undefined) => Math.round((v ?? 0) * mult * 10) / 10;
  return {
    name: t.name,
    slot: t.slot,
    hp: Math.round((t.hp ?? 0) * mult),
    atk: r(t.atk),
    def: r(t.def),
    // 속도는 층에 따라 커지지 않는다
    speed: t.speed ?? 0,
    weight: t.weight,
    value: Math.round((5 + t.weight * 2) * floor),
  };
}

/** 층을 깬 뒤 고를 장비 후보 (서로 다른 3개) */
export function rollItemChoices(rng: Rng, floor: number, count = 3): Item[] {
  const pool = [...ITEM_TEMPLATES];
  const out: Item[] = [];
  while (out.length < count && pool.length > 0) {
    const t = pick(rng, pool);
    pool.splice(pool.indexOf(t), 1);
    out.push(makeItem(t, floor));
  }
  return out;
}

export function describeItem(it: Item): string {
  const parts: string[] = [];
  if (it.atk) parts.push(`공격 ${sign(it.atk)}`);
  if (it.def) parts.push(`방어 ${sign(it.def)}`);
  if (it.hp) parts.push(`체력 ${sign(it.hp)}`);
  if (it.speed) parts.push(`속도 ${sign(it.speed)}`);
  return parts.join('  ');
}

function sign(v: number): string {
  return v > 0 ? `+${v}` : `${v}`;
}
