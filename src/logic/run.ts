import { BALANCE, CanopyId } from '../balance';
import { EquipSlot, Item, makeWeapon, Stats, WEAPONS } from './items';
import { FloorMap } from './floor';
import { MetaSave } from './save';
import { WeatherKind } from './weather';

/** 한 판 동안의 상태 */
export interface RunState {
  floor: number;
  hp: number;
  equipment: Partial<Record<EquipSlot, Item>>;
  /** 이번 판에서 모은 금화 (탈출해야 내 것이 됨) */
  gold: number;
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
    floor: 1,
    hp: 0,
    equipment: {},
    gold: 0,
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
  // 대장간: 시작 무기
  run.equipment.weapon = makeWeapon(WEAPONS[1], BALANCE.town.smithyStartWeapon[meta.buildings.smithy]);
  // 지난 판에 맡긴 장비
  if (meta.storage) {
    const it = meta.storage;
    meta.storage = null;
    equipInto(run, it);
  }
  run.hp = playerStats(run, meta).hp;
  return run;
}

export function totalWeight(run: RunState): number {
  const gear = Object.values(run.equipment).reduce((s, it) => s + (it?.weight ?? 0), 0);
  return Math.max(0, gear + Math.floor(run.gold / BALANCE.loot.goldPerWeight));
}

export function playerStats(run: RunState, meta: MetaSave): Stats {
  const p = BALANCE.player;
  const apo = meta.buildings.apothecary;
  const s: Stats = {
    hp: p.hp + (apo > 0 ? BALANCE.town.apothecaryHp[apo - 1] : 0),
    atk: p.atk + run.bonusAtk,
    def: p.def,
    speed: 0,
  };
  for (const it of Object.values(run.equipment)) {
    if (!it) continue;
    s.hp += it.hp;
    s.atk += it.atk;
    s.def += it.def;
  }
  s.speed = Math.max(1, p.speed - Math.floor(totalWeight(run) / p.speedPerWeight));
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

/** 장비가 들어갈 칸 (장신구는 빈 칸 먼저, 둘 다 차 있으면 장신구1을 바꿈) */
export function slotFor(run: RunState, item: Item): EquipSlot {
  if (item.slot !== 'charm') return item.slot;
  if (!run.equipment.charm1) return 'charm1';
  if (!run.equipment.charm2) return 'charm2';
  return 'charm1';
}

function equipInto(run: RunState, item: Item): Item | undefined {
  const slot = slotFor(run, item);
  const old = run.equipment[slot];
  run.equipment[slot] = item;
  return old;
}

/** 장비를 끼운다. 같은 칸 장비는 버려진다. 최대 체력이 늘면 현재 체력도 그만큼 는다. */
export function equip(run: RunState, meta: MetaSave, item: Item): Item | undefined {
  const before = playerStats(run, meta).hp;
  const old = equipInto(run, item);
  const after = playerStats(run, meta).hp;
  run.hp = Math.max(1, Math.min(after, run.hp + (after - before)));
  return old;
}

export function unequip(run: RunState, meta: MetaSave, slot: EquipSlot): void {
  delete run.equipment[slot];
  run.hp = Math.min(run.hp, playerStats(run, meta).hp);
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

export function gearValue(run: RunState): number {
  return Object.values(run.equipment).reduce((s, it) => s + (it?.value ?? 0), 0);
}

/** 낙하 구간에서 쓰는 값 (무게·낙하산·공포에 따라 바뀜) */
export function fallParams(floor: number, weight: number, canopy: CanopyId = 'basic', fear = 0) {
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
    /** 공포가 높으면 조작이 흔들린다 (0이면 안 흔들림) */
    wobble: Math.max(0, fear - BALANCE.fear.fallWobbleFrom + 1) * 60,
  };
}

/** 낙하산을 펼 수 있는 최대 무게 (적정 무게의 1.5배) */
export function maxDeployWeight(canopy: CanopyId = 'basic'): number {
  return Math.floor(canopyInfo(canopy).optimal * BALANCE.fall.maxOverRatio);
}

export function canDeploy(run: RunState): boolean {
  return totalWeight(run) <= maxDeployWeight(run.canopy);
}

/** 전투 보상 금화 */
export function battleGold(floor: number, kind: 'combat' | 'elite' | 'boss'): number {
  const l = BALANCE.loot;
  if (kind === 'boss') return l.bossGold;
  const g = l.goldBase + l.goldPerFloor * floor;
  return Math.round(kind === 'elite' ? g * l.eliteGoldMult : g);
}

/** 탈출 성공 시 받는 금화 (모은 금화 + 장비 값) */
export function escapeReward(run: RunState): number {
  return run.gold + gearValue(run);
}

/** 실패(전사·추락) 시 남는 금화 */
export function failReward(run: RunState): number {
  return Math.floor(run.gold * BALANCE.loot.keepOnFail);
}

// ---------- 히든 방 (낙하 중) ----------

export function hiddenGold(floor: number): number {
  return BALANCE.fall.hidden.goldPerFloor * floor;
}

export function ghostSilk(floor: number): Item {
  return {
    uid: 900000 + floor,
    name: '유령 비단',
    slot: 'charm',
    rarity: 'rare',
    hp: 0,
    atk: 0,
    def: 0,
    weight: BALANCE.fall.hidden.silkWeight,
    value: 20 * floor,
    skills: [],
  };
}

/** 히든 방 입구가 나올지 정한다. 나온다면 낙하 거리의 몇 % 지점인지 돌려준다 */
export function rollHiddenEntrance(floor: number, rng: () => number): number | null {
  const h = BALANCE.fall.hidden;
  if (floor < h.minFloor || rng() >= h.chance) return null;
  return h.minProgress + rng() * (h.maxProgress - h.minProgress);
}
