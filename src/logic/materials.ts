import { BALANCE } from '../balance';
import { Rng, pick } from './rng';

/**
 * 재료 (금화 대신, 2026-12-10 기획). 재화이자 무게.
 * 몬스터는 재료만 떨어뜨리고, 어느 부위로 쓰러뜨렸는지에 따라 재료가 다르다.
 * 가치(value)는 상점 값과 던지기 피해에 쓴다.
 */
export type MatId = 'bone' | 'hide' | 'fang' | 'iron' | 'lens' | 'feather' | 'sinew' | 'vial' | 'stone' | 'core';

export interface Material {
  id: MatId;
  name: string;
  /** kg (한 개) */
  weight: number;
  value: number;
  tier: 1 | 2 | 3;
}

export const MATERIALS: Record<MatId, Material> = {
  bone: { id: 'bone', name: '뼛조각', weight: 0.5, value: 2, tier: 1 },
  hide: { id: 'hide', name: '질긴 가죽', weight: 0.5, value: 2, tier: 1 },
  fang: { id: 'fang', name: '이빨', weight: 0.2, value: 3, tier: 1 },
  iron: { id: 'iron', name: '녹슨 쇳조각', weight: 1, value: 3, tier: 1 },
  sinew: { id: 'sinew', name: '힘줄', weight: 0.3, value: 5, tier: 2 },
  feather: { id: 'feather', name: '검은 깃털', weight: 0.1, value: 4, tier: 2 },
  lens: { id: 'lens', name: '흐린 수정체', weight: 0.2, value: 6, tier: 2 },
  vial: { id: 'vial', name: '검은 약병', weight: 0.3, value: 6, tier: 2 },
  stone: { id: 'stone', name: '석상 파편', weight: 1.5, value: 8, tier: 3 },
  core: { id: 'core', name: '공포 결정', weight: 0.3, value: 15, tier: 3 },
};

export const MAT_IDS = Object.keys(MATERIALS) as MatId[];

export type Bag = Partial<Record<MatId, number>>;

export function bagWeight(bag: Bag): number {
  return MAT_IDS.reduce((s, id) => s + (bag[id] ?? 0) * MATERIALS[id].weight, 0);
}

export function bagValue(bag: Bag): number {
  return MAT_IDS.reduce((s, id) => s + (bag[id] ?? 0) * MATERIALS[id].value, 0);
}

export function bagCount(bag: Bag): number {
  return MAT_IDS.reduce((s, id) => s + (bag[id] ?? 0), 0);
}

export function addTo(bag: Bag, add: Bag): void {
  for (const id of MAT_IDS) if (add[id]) bag[id] = (bag[id] ?? 0) + add[id]!;
}

export function hasAll(bag: Bag, cost: Bag): boolean {
  return MAT_IDS.every((id) => (bag[id] ?? 0) >= (cost[id] ?? 0));
}

export function payExact(bag: Bag, cost: Bag): boolean {
  if (!hasAll(bag, cost)) return false;
  for (const id of MAT_IDS) if (cost[id]) bag[id] = (bag[id] ?? 0) - cost[id]!;
  return true;
}

/** "뼛조각 2, 가죽 1" */
export function describeBag(bag: Bag, have?: Bag): string {
  const parts = MAT_IDS.filter((id) => bag[id]).map((id) => {
    const need = bag[id]!;
    const h = have ? ` (${have[id] ?? 0})` : '';
    return `${MATERIALS[id].name} ${need}${h}`;
  });
  return parts.length ? parts.join(', ') : '없음';
}

/**
 * 탑 상점: 가치만큼 재료를 낸다. 무게 대비 가치가 낮은(무거운) 재료부터 낸다 → 가벼워진다.
 * 낼 수 없으면 false.
 */
export function payValue(bag: Bag, price: number): boolean {
  if (bagValue(bag) < price) return false;
  const order = MAT_IDS.filter((id) => bag[id]).sort(
    (a, b) => MATERIALS[a].value / MATERIALS[a].weight - MATERIALS[b].value / MATERIALS[b].weight,
  );
  let left = price;
  for (const id of order) {
    while (left > 0 && (bag[id] ?? 0) > 0) {
      bag[id]! -= 1;
      left -= MATERIALS[id].value;
    }
    if (left <= 0) break;
  }
  return true;
}

/** 쓰러뜨린 부위의 재료 + (정예) 공포 결정 */
export function battleDrops(
  partDrop: MatId,
  baseDrop: MatId,
  floor: number,
  kind: 'combat' | 'elite' | 'boss' | 'hidden',
  rng: Rng,
): Bag {
  const l = BALANCE.loot;
  const elite = kind === 'elite' || kind === 'hidden';
  let n = 1 + Math.floor((floor - 1) / l.perFloorStep);
  if (elite) n *= l.eliteMult;
  if (kind === 'boss') n *= 3;
  const bag: Bag = {};
  addTo(bag, { [partDrop]: n });
  addTo(bag, { [baseDrop]: 1 });
  if (elite && rng() < l.eliteCoreChance) addTo(bag, { core: 1 });
  if (kind === 'boss') addTo(bag, { core: l.bossCores });
  return bag;
}

/** 보물 상자 재료: 층이 높을수록 많고 귀하다 */
export function treasureMats(floor: number, rng: Rng): Bag {
  const tier = floor >= 6 ? 3 : floor >= 3 ? 2 : 1;
  const pool = MAT_IDS.filter((id) => MATERIALS[id].tier <= tier && id !== 'core');
  const bag: Bag = {};
  const kinds = 2;
  for (let i = 0; i < kinds; i++) addTo(bag, { [pick(rng, pool)]: 1 + Math.floor(floor / 2) });
  return bag;
}

/** 히든 방의 귀한 재료 */
export function rareMats(floor: number): Bag {
  return { core: 1 + Math.floor(floor / 4), lens: 2, sinew: 2 };
}

/** 교환소에서 받을 수 없는 재료 (내는 것만 가능): 공포 결정은 정예·보스에서만 */
export function canReceive(id: MatId): boolean {
  return !(BALANCE.exchange.notReceivable as readonly MatId[]).includes(id);
}

/** 교환 견적: 내는 재료 가치의 rate만큼을 원하는 재료로 (내림). waste = 버려지는 가치 */
export function exchangeQuote(give: Bag, want: MatId): { value: number; receive: number; waste: number } {
  const value = bagValue(give);
  if (!canReceive(want) || give[want]) return { value, receive: 0, waste: value };
  const budget = value * BALANCE.exchange.rate;
  const receive = Math.floor(budget / MATERIALS[want].value + 1e-9);
  return { value, receive, waste: Math.round((budget - receive * MATERIALS[want].value) * 10) / 10 };
}

/** 창고에서 give를 내고 want를 받는다. 받은 개수 (0이면 아무것도 안 함) */
export function exchange(stash: Bag, give: Bag, want: MatId): number {
  const q = exchangeQuote(give, want);
  if (q.receive <= 0 || !hasAll(stash, give)) return 0;
  payExact(stash, give);
  addTo(stash, { [want]: q.receive });
  return q.receive;
}
