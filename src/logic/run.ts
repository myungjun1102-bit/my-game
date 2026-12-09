import { BALANCE } from '../balance';
import { Item, Slot, Stats } from './items';
import { MetaSave } from './save';
import { WeatherKind } from './weather';

/** 한 판 동안의 상태 */
export interface RunState {
  floor: number;
  hp: number;
  equipment: Partial<Record<Slot, Item>>;
  /** 이번 판에서 모은 골드 (탈출해야 내 것이 됨) */
  gold: number;
  canopyMax: number;
  seed: number;
  reachedSummit: boolean;
  /** 이벤트 등으로 얻은 이번 판 한정 공격력 */
  bonusAtk: number;
  /** 마지막으로 발코니 문이 나온 뒤 지난 층 수 */
  floorsSinceBalcony: number;
  /** 지금 뛰어내리면 만날 날씨 (발코니·옥상에서 정해짐) */
  weather: WeatherKind | null;
}

export function newRun(meta: MetaSave, seed: number): RunState {
  const base = baseStats(meta);
  return {
    floor: 1,
    hp: base.hp,
    equipment: {},
    gold: 0,
    canopyMax: BALANCE.fall.canopyDurability + meta.upgrades.canopy * BALANCE.upgrades.canopy.perLevel,
    seed,
    reachedSummit: false,
    bonusAtk: 0,
    floorsSinceBalcony: 0,
    weather: null,
  };
}

export function baseStats(meta: MetaSave): Stats {
  const p = BALANCE.player;
  return {
    hp: p.hp + meta.upgrades.maxHp * BALANCE.upgrades.maxHp.perLevel,
    atk: p.atk,
    def: p.def,
    speed: p.speed,
  };
}

export function playerStats(run: RunState, meta: MetaSave): Stats {
  const s = baseStats(meta);
  s.atk += run.bonusAtk;
  for (const it of Object.values(run.equipment)) {
    if (!it) continue;
    s.hp += it.hp;
    s.atk += it.atk;
    s.def += it.def;
    s.speed += it.speed;
  }
  s.speed = Math.max(0.3, s.speed);
  return s;
}

/** 장비를 끼운다. 같은 자리 장비는 버려진다. 최대 체력이 늘면 현재 체력도 그만큼 는다. */
export function equip(run: RunState, meta: MetaSave, item: Item): Item | undefined {
  const before = playerStats(run, meta).hp;
  const old = run.equipment[item.slot];
  run.equipment[item.slot] = item;
  const after = playerStats(run, meta).hp;
  run.hp = Math.max(1, Math.min(after, run.hp + (after - before)));
  return old;
}

export function unequip(run: RunState, meta: MetaSave, slot: Slot): void {
  delete run.equipment[slot];
  run.hp = Math.min(run.hp, playerStats(run, meta).hp);
}

export function heal(run: RunState, meta: MetaSave, ratio: number): void {
  const max = playerStats(run, meta).hp;
  run.hp = Math.min(max, run.hp + Math.round(max * ratio));
}

export function totalWeight(run: RunState): number {
  const gear = Object.values(run.equipment).reduce((s, it) => s + (it?.weight ?? 0), 0);
  return Math.max(0, gear + Math.floor(run.gold / BALANCE.loot.goldPerWeight));
}

export function gearValue(run: RunState): number {
  return Object.values(run.equipment).reduce((s, it) => s + (it?.value ?? 0), 0);
}

/** 낙하 구간에서 쓰는 값 (무게에 따라 바뀜) */
export function fallParams(floor: number, weight: number) {
  const f = BALANCE.fall;
  const over = Math.max(0, weight - f.canopyOptimalWeight);
  const fallSpeed = f.baseFallSpeed * (1 + over * f.overSpeedPerKg);
  const steerFactor = Math.max(f.minSteerFactor, 1 - over * f.overSteerPerKg);
  return {
    distance: floor * f.distancePerFloor,
    fallSpeed,
    steerAccel: f.steerAccel * steerFactor,
    steerMaxSpeed: f.steerMaxSpeed * Math.sqrt(steerFactor),
    steerFactor,
  };
}

/** 낙하산을 펼 수 있는 최대 무게 (적정 무게의 1.5배) */
export function maxDeployWeight(): number {
  return Math.floor(BALANCE.fall.canopyOptimalWeight * BALANCE.fall.maxOverRatio);
}

export function canDeploy(run: RunState): boolean {
  return totalWeight(run) <= maxDeployWeight();
}

/** 탈출 성공 시 받는 골드 (모은 골드 + 장비 값) */
export function escapeReward(run: RunState): number {
  return run.gold + gearValue(run) + (run.reachedSummit ? BALANCE.loot.summitBonus : 0);
}

/** 실패(전사·추락) 시 남는 골드 */
export function failReward(run: RunState): number {
  return Math.floor(run.gold * BALANCE.loot.keepOnFail);
}

/** 히든 방 보상 (셋 중 하나를 고른다) */
export type HiddenRewardId = 'gold' | 'repair' | 'silk';

export function hiddenGold(floor: number): number {
  return BALANCE.fall.hidden.goldPerFloor * floor;
}

export function ghostSilk(floor: number): Item {
  return {
    name: '유령 비단',
    slot: 'charm',
    hp: 0,
    atk: 0,
    def: 0,
    speed: 0.1,
    weight: BALANCE.fall.hidden.silkWeight,
    value: 20 * floor,
  };
}

/** 히든 방에 들어갈지 정한다. 들어간다면 낙하 거리의 몇 % 지점인지 돌려준다 */
export function rollHiddenEntrance(floor: number, rng: () => number): number | null {
  const h = BALANCE.fall.hidden;
  if (floor < h.minFloor || rng() >= h.chance) return null;
  return h.minProgress + rng() * (h.maxProgress - h.minProgress);
}
