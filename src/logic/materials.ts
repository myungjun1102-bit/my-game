import { BALANCE } from '../balance';
import { Rng, pick } from './rng';

/**
 * 재료 (금화 대신, 2026-12-10 기획). 재화이자 무게.
 * 몬스터는 재료만 떨어뜨리고, 어느 부위로 쓰러뜨렸는지에 따라 재료가 다르다.
 * 가치(value)는 상점 값과 던지기 피해에 쓴다.
 */
/** 등급이 있는 재료 4종: 낡은(1) < 괜찮은(2) < 쓸모있는(3). 뒤에 붙은 숫자가 등급 (없으면 낡은) */
export type GradedBase = 'bone' | 'hide' | 'iron' | 'sinew';
export type MatId =
  | GradedBase
  | 'bone2' | 'bone3' | 'hide2' | 'hide3' | 'iron2' | 'iron3' | 'sinew2' | 'sinew3'
  | 'fang' | 'lens' | 'feather' | 'vial' | 'stone' | 'core';
export type Grade = 1 | 2 | 3;

export interface Material {
  id: MatId;
  name: string;
  /** kg (한 개) */
  weight: number;
  value: number;
  tier: 1 | 2 | 3;
  /** 등급 있는 재료면 바탕 재료와 등급 */
  base?: GradedBase;
  grade?: Grade;
}

export const GRADED_BASES: GradedBase[] = ['bone', 'hide', 'iron', 'sinew'];
export const GRADE_LABEL: Record<Grade, string> = { 1: '낡은', 2: '괜찮은', 3: '쓸모있는' };

const graded = (base: GradedBase, name: string, weight: number, value: number, tier: 1 | 2 | 3): Material[] =>
  ([1, 2, 3] as Grade[]).map((g) => ({
    id: (g === 1 ? base : `${base}${g}`) as MatId,
    name: `${GRADE_LABEL[g]} ${name}`,
    weight,
    value: Math.round(value * BALANCE.grade.valueMult[g - 1] * 10) / 10,
    tier,
    base,
    grade: g,
  }));

const LIST: Material[] = [
  ...graded('bone', '뼛조각', 0.5, 2, 1),
  ...graded('hide', '질긴 가죽', 0.5, 2, 1),
  { id: 'fang', name: '이빨', weight: 0.2, value: 3, tier: 1 },
  ...graded('iron', '쇳조각', 1, 3, 1),
  ...graded('sinew', '힘줄', 0.3, 5, 2),
  { id: 'feather', name: '검은 깃털', weight: 0.1, value: 4, tier: 2 },
  { id: 'lens', name: '흐린 수정체', weight: 0.2, value: 6, tier: 2 },
  { id: 'vial', name: '검은 약병', weight: 0.3, value: 6, tier: 2 },
  { id: 'stone', name: '석상 파편', weight: 1.5, value: 8, tier: 3 },
  { id: 'core', name: '공포 결정', weight: 0.3, value: 15, tier: 3 },
];

export const MATERIALS = Object.fromEntries(LIST.map((m) => [m.id, m])) as Record<MatId, Material>;

/** 등급 있는 재료를 원하는 등급으로 (등급 없는 재료는 그대로) */
export function withGrade(id: MatId, grade: Grade): MatId {
  const base = MATERIALS[id].base;
  if (!base) return id;
  return (grade === 1 ? base : `${base}${grade}`) as MatId;
}

/** 합치기로 만들 수 있는 한 등급 위 재료 (없으면 null) */
export function nextGrade(id: MatId): MatId | null {
  const m = MATERIALS[id];
  if (!m.grade || m.grade >= 3) return null;
  return withGrade(id, (m.grade + 1) as Grade);
}

/** 가방 속 등급 재료를 모두 같은 등급으로 */
export function gradeBag(bag: Bag, grade: Grade): Bag {
  const out: Bag = {};
  for (const id of Object.keys(bag) as MatId[]) addTo(out, { [withGrade(id, grade)]: bag[id] });
  return out;
}

/** 층에 따라 떨어지는 등급: 1~3층 낡은, 4~6층 괜찮은, 7층~ 쓸모있는. 경계 층은 다음 등급이 섞인다. 정예·보스는 한 등급 위 */
export function dropGrade(floor: number, rng: Rng | null, bonus = 0): Grade {
  const g = BALANCE.grade;
  let grade = floor >= g.floors[1] ? 3 : floor >= g.floors[0] ? 2 : 1;
  if (rng && (g.floors as readonly number[]).includes(floor + 1) && rng() < g.borderMix) grade += 1;
  return Math.min(3, grade + bonus) as Grade;
}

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
  const grade = dropGrade(floor, rng, elite || kind === 'boss' ? 1 : 0);
  const bag: Bag = {};
  addTo(bag, { [withGrade(partDrop, grade)]: n });
  addTo(bag, { [withGrade(baseDrop, grade)]: 1 });
  if (elite && rng() < l.eliteCoreChance) addTo(bag, { core: 1 });
  if (kind === 'boss') addTo(bag, { core: l.bossCores });
  return bag;
}

/** 보물 상자 재료: 층이 높을수록 많고 귀하다 */
export function treasureMats(floor: number, rng: Rng): Bag {
  const tier = floor >= 6 ? 3 : floor >= 3 ? 2 : 1;
  const pool = MAT_IDS.filter((id) => MATERIALS[id].tier <= tier && id !== 'core' && (MATERIALS[id].grade ?? 1) === 1);
  const bag: Bag = {};
  const kinds = 2;
  for (let i = 0; i < kinds; i++) addTo(bag, { [withGrade(pick(rng, pool), dropGrade(floor, rng))]: 1 + Math.floor(floor / 2) });
  return bag;
}

/** 히든 방의 귀한 재료 */
export function rareMats(floor: number): Bag {
  return { core: 1 + Math.floor(floor / 4), lens: 2, [withGrade('sinew', dropGrade(floor, null, 1))]: 2 };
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

/** 합치기: 같은 재료 3개 → 한 등급 위 1개. 성공하면 true */
export function mergeUp(stash: Bag, id: MatId): boolean {
  const up = nextGrade(id);
  const n = BALANCE.grade.mergeCount;
  if (!up || (stash[id] ?? 0) < n) return false;
  stash[id]! -= n;
  addTo(stash, { [up]: 1 });
  return true;
}
