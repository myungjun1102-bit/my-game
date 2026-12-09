import { BALANCE, UpgradeId } from '../balance';

/** 판이 끝나도 남는 것 (메타 진행). localStorage에 저장 */
export interface MetaSave {
  gold: number;
  upgrades: Record<UpgradeId, number>;
  runs: number;
  bestFloor: number;
  escapes: number;
  cures: number;
}

const KEY = 'lastCanopy.save.v1';

export function defaultSave(): MetaSave {
  return { gold: 0, upgrades: { maxHp: 0, canopy: 0 }, runs: 0, bestFloor: 0, escapes: 0, cures: 0 };
}

export function loadSave(storage: Pick<Storage, 'getItem'> = localStorage): MetaSave {
  try {
    const raw = storage.getItem(KEY);
    if (!raw) return defaultSave();
    const d = defaultSave();
    const parsed = JSON.parse(raw) as Partial<MetaSave>;
    return { ...d, ...parsed, upgrades: { ...d.upgrades, ...(parsed.upgrades ?? {}) } };
  } catch {
    return defaultSave();
  }
}

export function writeSave(s: MetaSave, storage: Pick<Storage, 'setItem'> = localStorage): void {
  try {
    storage.setItem(KEY, JSON.stringify(s));
  } catch {
    // 저장소를 못 쓰는 환경(일부 임베드 등)에서는 이번 세션 동안만 유지
  }
}

export function resetSave(storage: Pick<Storage, 'removeItem'> = localStorage): void {
  try {
    storage.removeItem(KEY);
  } catch {
    // 무시
  }
}

export function upgradeCost(id: UpgradeId, level: number): number {
  return BALANCE.upgrades[id].baseCost * (level + 1);
}

export function canBuy(s: MetaSave, id: UpgradeId): boolean {
  const lvl = s.upgrades[id];
  return lvl < BALANCE.upgrades[id].maxLevel && s.gold >= upgradeCost(id, lvl);
}

export function buyUpgrade(s: MetaSave, id: UpgradeId): boolean {
  if (!canBuy(s, id)) return false;
  s.gold -= upgradeCost(id, s.upgrades[id]);
  s.upgrades[id] += 1;
  return true;
}
