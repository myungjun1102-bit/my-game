import { BALANCE, CanopyId } from '../balance';
import { EquipSlot, Item, Stats } from './items';
import { FloorMap } from './floor';
import { addTo, Bag, bagWeight } from './materials';
import { loadoutItems, MetaSave } from './save';
import { WeatherKind } from './weather';

export type ConsumableId = 'potion' | 'tonic';
export const CONSUMABLE_LABEL: Record<ConsumableId, string> = { potion: '회복약', tonic: '진정제' };

/** 한 판 동안의 상태 */
export interface RunState {
  floor: number;
  hp: number;
  /** 마을에서 들고 온 장비. 탑 안에서는 바뀌지 않는다 (죽어도 남음) */
  equipment: Partial<Record<EquipSlot, Item>>;
  /** 이번 판에 모은 재료 (탈출해야 마을 창고로) */
  materials: Bag;
  /** 이번 판에 얻은 레시피 두루마리 (0kg, 탈출해야 등록) */
  scrolls: string[];
  /** 상점에서 산 소모품 */
  consumables: Record<ConsumableId, number>;
  /** 히든 방 유령 비단: 이번 판 무게 -4kg */
  silk: boolean;
  canopy: CanopyId;
  /** 낙하산 현재 내구도 (전투 중 찢기면 줄어듦) */
  canopyDur: number;
  /** 공포 0~10 */
  fear: number;
  seed: number;
  reachedSummit: boolean;
  /** 이벤트로 얻은 이번 판 한정 공격력 */
  bonusAtk: number;
  /** 탈출구 없는 층이 몇 층째인지 */
  floorsSinceExit: number;
  /** 지금 뛰어내리면 만날 날씨 (탈출구에서 정해짐) */
  weather: WeatherKind | null;
  /** 지금 층의 지도와 내 위치 */
  map: FloorMap | null;
  playerX: number;
}

export function canopyInfo(id: CanopyId) {
  return BALANCE.canopies[id];
}

export function newRun(meta: MetaSave, seed: number): RunState {
  const run: RunState = {
    floor: Math.max(1, Math.min(meta.startFloor ?? 1, meta.unlockedFloor ?? 1)),
    hp: 0,
    equipment: loadoutItems(meta),
    materials: {},
    scrolls: [],
    consumables: { potion: 0, tonic: 0 },
    silk: false,
    canopy: meta.canopy,
    canopyDur: canopyInfo(meta.canopy).durability,
    fear: 0,
    seed,
    reachedSummit: false,
    bonusAtk: 0,
    floorsSinceExit: 0,
    weather: null,
    map: null,
    playerX: 120,
  };
  run.hp = playerStats(run, meta).hp;
  return run;
}

export function gearWeight(run: RunState): number {
  return Object.values(run.equipment).reduce((s, it) => s + (it?.weight ?? 0), 0);
}

/** 무게 합계 = 장비 + 재료 (소수 첫째 자리) */
export function totalWeight(run: RunState): number {
  const w = gearWeight(run) + bagWeight(run.materials) + (run.silk ? BALANCE.fall.hidden.silkWeight : 0);
  return Math.max(0, Math.round(w * 10) / 10);
}

/** 무게 5kg마다 게이지·박자 -10% */
export function gaugeMult(weight: number): number {
  const c = BALANCE.combat;
  return Math.max(c.minGaugeMult, 1 - Math.floor(weight / c.weightStep) * c.weightSlow);
}

export function playerStats(run: RunState, meta: MetaSave): Stats {
  const p = BALANCE.player;
  const apo = meta.buildings.apothecary;
  const s: Stats = {
    hp: p.hp + (apo > 0 ? BALANCE.town.apothecaryHp[apo - 1] : 0),
    atk: p.atk + run.bonusAtk,
    def: p.def,
    speed: p.speed,
  };
  for (const it of Object.values(run.equipment)) {
    if (!it) continue;
    s.hp += it.hp;
    s.atk += it.atk;
    s.def += it.def;
  }
  return s;
}

/** 지금 쓸 수 있는 기술 (무기 2개 + 장신구마다 1개, 무기가 없으면 주먹) */
export function skillsOf(run: RunState): string[] {
  const w = run.equipment.weapon;
  const out = w ? [...w.skills] : ['punch'];
  for (const s of ['charm1', 'charm2'] as const) {
    const c = run.equipment[s];
    if (c) out.push(...c.skills.filter((k) => !out.includes(k)));
  }
  return out;
}

export function gainMaterials(run: RunState, bag: Bag): void {
  addTo(run.materials, bag);
}

export function heal(run: RunState, meta: MetaSave, ratio: number): void {
  const max = playerStats(run, meta).hp;
  run.hp = Math.min(max, run.hp + Math.round(max * ratio));
}

export function addFear(run: RunState, delta: number): void {
  run.fear = Math.max(0, Math.min(BALANCE.fear.max, run.fear + delta));
}

export function repairCanopy(run: RunState, n: number): void {
  run.canopyDur = Math.min(canopyInfo(run.canopy).durability, run.canopyDur + n);
}

/** 낙하 구간에서 쓰는 값 (무게·낙하산에 따라 바뀜) */
export function fallParams(floor: number, weight: number, canopy: CanopyId = 'basic') {
  const f = BALANCE.fall;
  const c = canopyInfo(canopy);
  const over = Math.max(0, weight - c.optimal);
  const fallSpeed = f.baseFallSpeed * (1 + over * f.overSpeedPerKg);
  const steerFactor = Math.max(f.minSteerFactor, 1 - over * f.overSteerPerKg) * c.steer;
  return {
    distance: floor * f.distancePerFloor,
    fallSpeed,
    steerAccel: f.steerAccel * steerFactor,
    steerMaxSpeed: f.steerMaxSpeed * Math.sqrt(steerFactor),
    steerFactor,
  };
}

/** 낙하산을 펼 수 있는 최대 무게 (적정 무게의 1.5배) */
export function maxDeployWeight(canopy: CanopyId = 'basic'): number {
  return Math.floor(canopyInfo(canopy).optimal * BALANCE.fall.maxOverRatio);
}

export function canDeploy(run: RunState): boolean {
  return totalWeight(run) <= maxDeployWeight(run.canopy);
}

/** 탈출 성공: 재료는 마을 창고로, 두루마리는 대장간에 등록. 새로 등록된 레시피를 돌려준다 */
export function settleEscape(run: RunState, meta: MetaSave): string[] {
  addTo(meta.materials, run.materials);
  const fresh = [...new Set(run.scrolls)].filter((id) => !meta.recipes.includes(id));
  meta.recipes.push(...fresh);
  return fresh;
}

// ---------- 히든 방 (낙하 중) ----------


/** 히든 방 입구가 나올지 정한다. 나온다면 낙하 거리의 몇 % 지점인지 돌려준다 */
export function rollHiddenEntrance(floor: number, rng: () => number): number | null {
  const h = BALANCE.fall.hidden;
  if (floor < h.minFloor || rng() >= h.chance) return null;
  return h.minProgress + rng() * (h.maxProgress - h.minProgress);
}
