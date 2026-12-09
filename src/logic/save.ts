import { BALANCE, BuildingId, CanopyId } from '../balance';
import { Item } from './items';
import { Reaction } from './monsters';

export interface BestiaryEntry {
  /** 때려 본 부위의 반응 */
  parts: Record<string, Reaction>;
  kills: number;
}

/** 판이 끝나도 남는 것 (메타 진행). localStorage에 저장 */
export interface MetaSave {
  gold: number;
  /** 마을 건물 단계 (0~3) */
  buildings: Record<BuildingId, number>;
  /** 다음 판에 들고 갈 낙하산 */
  canopy: CanopyId;
  /** 죽을 때 맡긴 장비 (다음 판 시작 장비) */
  storage: Item | null;
  bestiary: Record<string, BestiaryEntry>;
  runs: number;
  bestFloor: number;
  escapes: number;
  cures: number;
}

const KEY = 'lastCanopy.save.v2';

export function defaultSave(): MetaSave {
  return {
    gold: 0,
    buildings: { apothecary: 0, smithy: 0, workshop: 0, watchtower: 0 },
    canopy: 'basic',
    storage: null,
    bestiary: {},
    runs: 0,
    bestFloor: 0,
    escapes: 0,
    cures: 0,
  };
}

export function loadSave(storage: Pick<Storage, 'getItem'> = localStorage): MetaSave {
  try {
    const raw = storage.getItem(KEY);
    if (!raw) return defaultSave();
    const d = defaultSave();
    const parsed = JSON.parse(raw) as Partial<MetaSave>;
    return { ...d, ...parsed, buildings: { ...d.buildings, ...(parsed.buildings ?? {}) } };
  } catch {
    return defaultSave();
  }
}

export function writeSave(s: MetaSave, storage: Pick<Storage, 'setItem'> = localStorage): void {
  try {
    storage.setItem(KEY, JSON.stringify(s));
  } catch {
    // 저장소를 못 쓰는 환경에서는 이번 세션 동안만 유지
  }
}

export function resetSave(storage: Pick<Storage, 'removeItem'> = localStorage): void {
  try {
    storage.removeItem(KEY);
  } catch {
    // 무시
  }
}

export function buildingCost(level: number): number | null {
  return BALANCE.town.costs[level] ?? null;
}

export function canBuild(s: MetaSave, id: BuildingId): boolean {
  const cost = buildingCost(s.buildings[id]);
  return cost !== null && s.gold >= cost;
}

export function build(s: MetaSave, id: BuildingId): boolean {
  if (!canBuild(s, id)) return false;
  s.gold -= buildingCost(s.buildings[id])!;
  s.buildings[id] += 1;
  return true;
}

/** 지금 고를 수 있는 낙하산 */
export function unlockedCanopies(s: MetaSave): CanopyId[] {
  return ['basic', ...BALANCE.town.workshopUnlocks.slice(0, s.buildings.workshop)] as CanopyId[];
}

export function totalUpgrades(s: MetaSave): number {
  return Object.values(s.buildings).reduce((a, b) => a + b, 0);
}

export function bestiaryEntry(s: MetaSave, monsterId: string): BestiaryEntry {
  if (!s.bestiary[monsterId]) s.bestiary[monsterId] = { parts: {}, kills: 0 };
  return s.bestiary[monsterId];
}
