import { BALANCE } from '../balance';
import { Bag, Grade, gradeBag } from './materials';
import { Rng, pick } from './rng';

/**
 * 장비 (GAME_PLAN 5-3): 무기 1, 갑옷 1, 장신구 2.
 * 기술은 장비에서 나온다: 무기마다 기술 2개, 장신구마다 1개. 갑옷은 기술 없음.
 * 장비는 마을 대장간에서 재료 + 레시피로만 만들고 강화한다 (탑 안에서는 바뀌지 않음).
 */
export type Slot = 'weapon' | 'armor' | 'charm';
export type EquipSlot = 'weapon' | 'armor' | 'charm1' | 'charm2';
export type Rarity = 'common' | 'rare' | 'legend';

export const SLOT_LABEL: Record<EquipSlot, string> = {
  weapon: '무기',
  armor: '갑옷',
  charm1: '장신구1',
  charm2: '장신구2',
};

export const RARITY_LABEL: Record<Rarity, string> = { common: '일반', rare: '희귀', legend: '전설' };
export const RARITY_COLOR: Record<Rarity, number> = { common: 0x2a2633, rare: 0x1f3550, legend: 0x4a3510 };

export interface Stats {
  hp: number;
  atk: number;
  def: number;
  speed: number;
}

// ---------- 기술 ----------

export type PartEffect = 'blind' | 'slow' | 'weaken';

export interface Skill {
  id: string;
  name: string;
  desc: string;
  /** hit: 부위를 골라 때림 / heal: 체력 회복 / calm: 공포 감소 / smoke: 다음 적 행동 회피 / stun: 적 행동 취소 */
  kind: 'hit' | 'heal' | 'calm' | 'smoke' | 'stun';
  power?: number;
  hits?: number;
  ignoreDef?: boolean;
  /** 어느 부위를 때려도 이 효과를 준다 */
  forceEffect?: PartEffect;
  /** 쓰는 데 드는 MP (리듬 전투: MP만 있으면 박자와 상관없이 바로 나감) */
  mp?: number;
  /** 한 전투에 쓸 수 있는 횟수 */
  uses?: number;
}

export const SKILLS: Record<string, Skill> = {
  punch: { id: 'punch', name: '주먹', desc: '피해 0.6배', kind: 'hit', power: 0.6, mp: 15 },
  stab2: { id: 'stab2', name: '연속 찌르기', desc: '0.8배 × 2번', kind: 'hit', power: 0.8, hits: 2, mp: 30 },
  precise: { id: 'precise', name: '정밀 찌르기', desc: '1.4배 · 방어 무시', kind: 'hit', power: 1.4, ignoreDef: true, mp: 30 },
  slash: { id: 'slash', name: '베기', desc: '피해 1.2배', kind: 'hit', power: 1.2, mp: 25 },
  thrust: { id: 'thrust', name: '찌르기', desc: '피해 2배', kind: 'hit', power: 2, mp: 45 },
  pierce: { id: 'pierce', name: '꿰뚫기', desc: '1.4배 · 방어 무시', kind: 'hit', power: 1.4, ignoreDef: true, mp: 30 },
  check: { id: 'check', name: '견제', desc: '0.6배 · 적 공격 끊기', kind: 'stun', power: 0.6, mp: 40 },
  smash: { id: 'smash', name: '내려치기', desc: '피해 1.8배', kind: 'hit', power: 1.8, mp: 35 },
  legbreak: { id: 'legbreak', name: '다리 부수기', desc: '1배 · 어디든 느려짐', kind: 'hit', power: 1, forceEffect: 'slow', mp: 35 },
  potion: { id: 'potion', name: '성수 마시기', desc: '체력 30% 회복 · 전투당 1번', kind: 'heal', power: 0.3, uses: 1, mp: 40 },
  calm: { id: 'calm', name: '마음 가다듬기', desc: '공포 -2 · 전투당 1번', kind: 'calm', power: 2, uses: 1, mp: 30 },
  smoke: { id: 'smoke', name: '연막', desc: '적의 다음 공격을 피함', kind: 'smoke', mp: 50 },
};

// ---------- 장비 ----------

export interface Item {
  uid: number;
  /** 만든 레시피 */
  recipe: string;
  name: string;
  slot: Slot;
  rarity: Rarity;
  /** 강화 단계 */
  enhance: number;
  atk: number;
  def: number;
  hp: number;
  weight: number;
  skills: string[];
}

interface WeaponType {
  name: string;
  /** 무기 종류별 공격력 배율 */
  atkMult: number;
  weight: number;
  skills: [string, string];
}

/** 둔기(메이스)는 무겁다 → 무게와 연결 */
export const WEAPONS: WeaponType[] = [
  { name: '단검', atkMult: 0.8, weight: 2, skills: ['stab2', 'precise'] },
  { name: '검', atkMult: 1, weight: 4, skills: ['slash', 'thrust'] },
  { name: '창', atkMult: 1, weight: 4, skills: ['pierce', 'check'] },
  { name: '메이스', atkMult: 1.2, weight: 7, skills: ['smash', 'legbreak'] },
];

export const CHARMS: { name: string; skill: string }[] = [
  { name: '성수 병', skill: 'potion' },
  { name: '진정 부적', skill: 'calm' },
  { name: '연막 주머니', skill: 'smoke' },
];

const WEAPON_ATK: Record<Rarity, number> = { common: 5, rare: 12, legend: 25 };
const ARMOR: Record<Rarity, { def: number; weight: number }> = {
  common: { def: 2, weight: 3 },
  rare: { def: 5, weight: 6 },
  legend: { def: 10, weight: 10 },
};
const RARITY_WEIGHT_BONUS: Record<Rarity, number> = { common: 0, rare: 1, legend: 2 };

// ---------- 레시피 (탑에서 두루마리로 얻고, 탈출해야 등록) ----------

export interface Recipe {
  id: string;
  slot: Slot;
  rarity: Rarity;
  /** 무기 종류(WEAPONS 번호) 또는 장신구 종류(CHARMS 번호) */
  type: number;
  cost: Bag;
}

/** 레시피 등급에 맞는 재료 등급: 일반 = 낡은, 희귀 = 괜찮은, 전설 = 쓸모있는 */
const RARITY_GRADE: Record<Rarity, Grade> = { common: 1, rare: 2, legend: 3 };
const R = (id: string, slot: Slot, rarity: Rarity, type: number, cost: Bag): Recipe => ({ id, slot, rarity, type, cost: gradeBag(cost, RARITY_GRADE[rarity]) });

export const RECIPES: Recipe[] = [
  R('sword_c', 'weapon', 'common', 1, { iron: 2, bone: 2 }),
  R('dagger_c', 'weapon', 'common', 0, { bone: 3, fang: 1 }),
  R('armor_c', 'armor', 'common', 0, { hide: 3, iron: 1 }),
  R('spear_c', 'weapon', 'common', 2, { bone: 2, sinew: 2 }),
  R('mace_c', 'weapon', 'common', 3, { iron: 4, bone: 1 }),
  R('potion_c', 'charm', 'common', 0, { vial: 1, bone: 2 }),
  R('calm_c', 'charm', 'common', 1, { feather: 2, fang: 1 }),
  R('smoke_c', 'charm', 'common', 2, { hide: 2, vial: 1 }),
  R('sword_r', 'weapon', 'rare', 1, { iron: 4, sinew: 3, lens: 1 }),
  R('dagger_r', 'weapon', 'rare', 0, { fang: 3, lens: 2, sinew: 2 }),
  R('spear_r', 'weapon', 'rare', 2, { sinew: 4, feather: 3 }),
  R('mace_r', 'weapon', 'rare', 3, { iron: 6, stone: 1 }),
  R('armor_r', 'armor', 'rare', 0, { hide: 5, iron: 4, sinew: 2 }),
  R('sword_l', 'weapon', 'legend', 1, { stone: 3, core: 2, lens: 3 }),
  R('dagger_l', 'weapon', 'legend', 0, { lens: 4, core: 2, feather: 3 }),
  R('spear_l', 'weapon', 'legend', 2, { sinew: 6, core: 2, feather: 4 }),
  R('mace_l', 'weapon', 'legend', 3, { stone: 5, core: 2, iron: 4 }),
  R('armor_l', 'armor', 'legend', 0, { stone: 4, core: 2, hide: 6 }),
];

/** 처음부터 아는 레시피 */
export const START_RECIPES = ['sword_c', 'dagger_c', 'armor_c'];

export function recipeById(id: string): Recipe {
  return RECIPES.find((r) => r.id === id)!;
}

export function recipeName(r: Recipe): string {
  const base = r.slot === 'weapon' ? WEAPONS[r.type].name : r.slot === 'armor' ? '갑옷' : CHARMS[r.type].name;
  return r.slot === 'charm' ? base : `${RARITY_LABEL[r.rarity]} ${base}`;
}

let nextUid = 1;

/** 저장된 장비 uid와 겹치지 않게 한다 */
export function bumpUid(min: number): void {
  nextUid = Math.max(nextUid, min + 1);
}

/** 레시피 + 강화 단계로 장비 수치를 계산한다 */
export function craft(recipe: Recipe, enhance = 0, uid = nextUid++): Item {
  const e = BALANCE.town;
  const up = (v: number) => (v > 0 ? v + enhance * Math.max(1, Math.round(v * e.enhanceStat)) : 0);
  let atk = 0;
  let def = 0;
  let hp = 0;
  let weight = 0;
  let skills: string[] = [];
  if (recipe.slot === 'weapon') {
    const t = WEAPONS[recipe.type];
    atk = Math.round(WEAPON_ATK[recipe.rarity] * t.atkMult);
    weight = t.weight + RARITY_WEIGHT_BONUS[recipe.rarity];
    skills = [...t.skills];
  } else if (recipe.slot === 'armor') {
    def = ARMOR[recipe.rarity].def;
    weight = ARMOR[recipe.rarity].weight;
  } else {
    weight = 1;
    hp = enhance * 5;
    skills = [CHARMS[recipe.type].skill];
  }
  return {
    uid,
    recipe: recipe.id,
    name: `${recipeName(recipe)}${enhance ? ` +${enhance}` : ''}`,
    slot: recipe.slot,
    rarity: recipe.rarity,
    enhance,
    atk: up(atk),
    def: up(def),
    hp,
    weight: weight + enhance * e.enhanceWeight,
    skills,
  };
}

/** 강화 비용: 레시피 비용의 절반(올림) × 다음 단계 */
export function enhanceCost(item: Item): Bag {
  const r = recipeById(item.recipe);
  const out: Bag = {};
  for (const [id, n] of Object.entries(r.cost)) out[id as keyof Bag] = Math.ceil(n! / 2) * (item.enhance + 1);
  return out;
}

/** 탑에서 나오는 레시피 두루마리: 아직 모르는 것 중 층에 맞는 등급 */
export function rollScroll(rng: Rng, floor: number, known: string[]): string | null {
  const maxTier = floor >= 6 ? 2 : floor >= 3 ? 1 : 0;
  const tiers: Rarity[] = ['common', 'rare', 'legend'];
  const pool = RECIPES.filter((r) => !known.includes(r.id) && tiers.indexOf(r.rarity) <= maxTier);
  if (!pool.length) return null;
  // 높은 층일수록 좋은 등급이 잘 나온다
  const best = pool.filter((r) => tiers.indexOf(r.rarity) === Math.max(...pool.map((p) => tiers.indexOf(p.rarity))));
  return pick(rng, rng() < 0.6 ? best : pool).id;
}

export function describeItem(it: Item): string {
  const parts: string[] = [];
  if (it.atk) parts.push(`공격 +${it.atk}`);
  if (it.def) parts.push(`방어 +${it.def}`);
  if (it.hp) parts.push(`체력 +${it.hp}`);
  const sk = it.skills.map((s) => SKILLS[s].name).join(', ');
  return parts.join('  ') + (sk ? `${parts.length ? '\n' : ''}기술: ${sk}` : '');
}
