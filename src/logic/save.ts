import { BALANCE, BuildingId, CanopyId } from '../balance';
import { bumpUid, craft, EquipSlot, Item, recipeById, START_RECIPES } from './items';
import { Bag, hasAll, payExact } from './materials';
import { Reaction } from './monsters';

export interface BestiaryEntry {
  /** 때려 본 부위의 반응 */
  parts: Record<string, Reaction>;
  kills: number;
}

/** 판이 끝나도 남는 것 (메타 진행). localStorage에 저장 */
export interface MetaSave {
  /** 마을 창고의 재료 */
  materials: Bag;
  /** 대장간에 등록된 레시피 */
  recipes: string[];
  /** 만든 장비 (죽어도 남는다) */
  inventory: Item[];
  /** 탑에 들고 갈 장비 (uid) */
  loadout: Partial<Record<EquipSlot, number>>;
  /** 마을 건물 단계 (0~3) */
  buildings: Record<BuildingId, number>;
  /** 다음 판에 들고 갈 낙하산 */
  canopy: CanopyId;
  bestiary: Record<string, BestiaryEntry>;
  runs: number;
  bestFloor: number;
  /** 계단으로 올라가 본 가장 높은 층 (마을에서 여기까지 아무 층에서나 시작 가능) */
  unlockedFloor: number;
  /** 다음 판 시작 층 */
  startFloor: number;
  escapes: number;
  /** 전투 '합' 켜짐 (같은 타이밍이면 서로 무효). 없으면 켜짐 */
  clash?: boolean;
  cures: number;
}

const KEY = 'lastCanopy.save.v3';

export function defaultSave(): MetaSave {
  const sword = craft(recipeById('sword_c'));
  return {
    materials: {},
    recipes: [...START_RECIPES],
    inventory: [sword],
    loadout: { weapon: sword.uid },
    buildings: { apothecary: 0, smithy: 0, workshop: 0, watchtower: 0 },
    canopy: 'basic',
    bestiary: {},
    runs: 0,
    bestFloor: 0,
    unlockedFloor: 1,
    startFloor: 1,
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
    const s = { ...d, ...parsed, buildings: { ...d.buildings, ...(parsed.buildings ?? {}) } };
    bumpUid(Math.max(0, ...s.inventory.map((i) => i.uid)));
    return s;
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

// ---------- 마을 건물 ----------

export function buildingCost(level: number): Bag | null {
  return (BALANCE.town.costs[level] as Bag | undefined) ?? null;
}

export function canBuild(s: MetaSave, id: BuildingId): boolean {
  const cost = buildingCost(s.buildings[id]);
  return cost !== null && hasAll(s.materials, cost);
}

export function build(s: MetaSave, id: BuildingId): boolean {
  if (!canBuild(s, id)) return false;
  payExact(s.materials, buildingCost(s.buildings[id])!);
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

// ---------- 대장간: 제작·강화·장착 ----------

const RARITY_ORDER = ['common', 'rare', 'legend'];

export function canCraftRarity(s: MetaSave, rarity: string): boolean {
  return RARITY_ORDER.indexOf(rarity) <= RARITY_ORDER.indexOf(BALANCE.town.smithyMaxRarity[s.buildings.smithy]);
}

export function craftItem(s: MetaSave, recipeId: string): Item | null {
  const r = recipeById(recipeId);
  if (!s.recipes.includes(recipeId) || !canCraftRarity(s, r.rarity)) return null;
  if (!payExact(s.materials, r.cost)) return null;
  const it = craft(r);
  s.inventory.push(it);
  return it;
}

export function maxEnhance(s: MetaSave): number {
  return BALANCE.town.smithyMaxEnhance[s.buildings.smithy];
}

export function enhanceItem(s: MetaSave, uid: number, cost: Bag): boolean {
  const i = s.inventory.findIndex((x) => x.uid === uid);
  if (i < 0 || s.inventory[i].enhance >= maxEnhance(s)) return false;
  if (!payExact(s.materials, cost)) return false;
  const old = s.inventory[i];
  s.inventory[i] = craft(recipeById(old.recipe), old.enhance + 1, old.uid);
  return true;
}

/** 장비 칸에 넣거나 뺀다. 장신구는 빈 칸 먼저 */
export function toggleEquip(s: MetaSave, uid: number): void {
  const slots = Object.entries(s.loadout) as [EquipSlot, number][];
  const on = slots.find(([, u]) => u === uid);
  if (on) {
    delete s.loadout[on[0]];
    return;
  }
  const it = s.inventory.find((x) => x.uid === uid);
  if (!it) return;
  const slot: EquipSlot = it.slot !== 'charm' ? it.slot : !s.loadout.charm1 ? 'charm1' : !s.loadout.charm2 ? 'charm2' : 'charm1';
  s.loadout[slot] = uid;
}

export function loadoutItems(s: MetaSave): Partial<Record<EquipSlot, Item>> {
  const out: Partial<Record<EquipSlot, Item>> = {};
  for (const [slot, uid] of Object.entries(s.loadout) as [EquipSlot, number][]) {
    const it = s.inventory.find((x) => x.uid === uid);
    if (it) out[slot] = { ...it, skills: [...it.skills] };
  }
  return out;
}

export function bestiaryEntry(s: MetaSave, monsterId: string): BestiaryEntry {
  if (!s.bestiary[monsterId]) s.bestiary[monsterId] = { parts: {}, kills: 0 };
  return s.bestiary[monsterId];
}
