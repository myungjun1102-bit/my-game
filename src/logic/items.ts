import { BALANCE } from '../balance';
import { Rng, pick } from './rng';

/**
 * 장비 (GAME_PLAN 5-3): 무기 1, 갑옷 1, 장신구 2.
 * 기술은 장비에서 나온다: 무기마다 기술 2개, 장신구마다 1개. 갑옷은 기술 없음.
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
  /** 조준 흔들림(공포)의 영향을 받지 않음 */
  precise?: boolean;
  /** 어느 부위를 때려도 이 효과를 준다 */
  forceEffect?: PartEffect;
  /** 쓴 뒤 다시 쓰기까지 턴 */
  cooldown?: number;
  /** 한 전투에 쓸 수 있는 횟수 */
  uses?: number;
}

export const SKILLS: Record<string, Skill> = {
  punch: { id: 'punch', name: '주먹', desc: '피해 0.6배', kind: 'hit', power: 0.6 },
  stab2: { id: 'stab2', name: '연속 찌르기', desc: '0.6배 × 2번', kind: 'hit', power: 0.6, hits: 2 },
  precise: { id: 'precise', name: '정밀 찌르기', desc: '1배 · 공포에도 안 흔들림', kind: 'hit', power: 1, precise: true },
  slash: { id: 'slash', name: '베기', desc: '피해 1배', kind: 'hit', power: 1 },
  thrust: { id: 'thrust', name: '찌르기', desc: '1.5배 · 1턴 쉬어야 함', kind: 'hit', power: 1.5, cooldown: 1 },
  pierce: { id: 'pierce', name: '꿰뚫기', desc: '1.2배 · 방어 무시', kind: 'hit', power: 1.2, ignoreDef: true },
  check: { id: 'check', name: '견제', desc: '0.6배 · 적의 이번 행동 취소', kind: 'stun', power: 0.6, cooldown: 3 },
  smash: { id: 'smash', name: '내려치기', desc: '피해 1.7배', kind: 'hit', power: 1.7 },
  legbreak: { id: 'legbreak', name: '다리 부수기', desc: '1배 · 어디든 느려짐', kind: 'hit', power: 1, forceEffect: 'slow', cooldown: 2 },
  potion: { id: 'potion', name: '성수 마시기', desc: '체력 30% 회복 · 전투당 1번', kind: 'heal', power: 0.3, uses: 1 },
  calm: { id: 'calm', name: '마음 가다듬기', desc: '공포 -2 · 전투당 1번', kind: 'calm', power: 2, uses: 1 },
  smoke: { id: 'smoke', name: '연막', desc: '적의 다음 행동을 피함 · 3턴 쉼', kind: 'smoke', cooldown: 3 },
};

// ---------- 장비 ----------

export interface Item {
  uid: number;
  name: string;
  slot: Slot;
  rarity: Rarity;
  atk: number;
  def: number;
  hp: number;
  weight: number;
  /** 탈출에 성공하면 이만큼 금화로 바꿔 준다 */
  value: number;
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
const RARITY_VALUE: Record<Rarity, number> = { common: 20, rare: 60, legend: 150 };

let nextUid = 1;

export function makeWeapon(type: WeaponType, rarity: Rarity): Item {
  return {
    uid: nextUid++,
    name: `${RARITY_LABEL[rarity]} ${type.name}`,
    slot: 'weapon',
    rarity,
    atk: Math.round(WEAPON_ATK[rarity] * type.atkMult),
    def: 0,
    hp: 0,
    weight: type.weight + RARITY_WEIGHT_BONUS[rarity],
    value: RARITY_VALUE[rarity],
    skills: [...type.skills],
  };
}

export function makeArmor(rarity: Rarity): Item {
  const a = ARMOR[rarity];
  return {
    uid: nextUid++,
    name: `${RARITY_LABEL[rarity]} 갑옷`,
    slot: 'armor',
    rarity,
    atk: 0,
    def: a.def,
    hp: 0,
    weight: a.weight,
    value: RARITY_VALUE[rarity],
    skills: [],
  };
}

export function makeCharm(c: { name: string; skill: string }, rarity: Rarity): Item {
  return {
    uid: nextUid++,
    name: `${c.name}${rarity === 'common' ? '' : ` (${RARITY_LABEL[rarity]})`}`,
    slot: 'charm',
    rarity,
    atk: 0,
    def: 0,
    hp: { common: 0, rare: 10, legend: 25 }[rarity],
    weight: 1,
    value: RARITY_VALUE[rarity],
    skills: [c.skill],
  };
}

export function rollRarity(rng: Rng, floor: number): Rarity {
  const l = BALANCE.loot;
  const legend = l.legendBase + l.legendPerFloor * (floor - 1);
  const rare = l.rareBase + l.rarePerFloor * (floor - 1);
  const r = rng();
  if (r < legend) return 'legend';
  if (r < legend + rare) return 'rare';
  return 'common';
}

export function rollItem(rng: Rng, floor: number, rarity = rollRarity(rng, floor)): Item {
  const r = rng();
  if (r < 0.45) return makeWeapon(pick(rng, WEAPONS), rarity);
  if (r < 0.75) return makeArmor(rarity);
  return makeCharm(pick(rng, CHARMS), rarity);
}

/** 서로 다른 이름의 장비 후보 */
export function rollItemChoices(rng: Rng, floor: number, count = 3, minRarity?: Rarity): Item[] {
  const out: Item[] = [];
  for (let tries = 0; out.length < count && tries < 50; tries++) {
    let rarity = rollRarity(rng, floor);
    if (minRarity === 'rare' && rarity === 'common') rarity = 'rare';
    const it = rollItem(rng, floor, rarity);
    if (!out.some((o) => o.name === it.name)) out.push(it);
  }
  return out;
}

export function describeItem(it: Item): string {
  const parts: string[] = [];
  if (it.atk) parts.push(`공격 +${it.atk}`);
  if (it.def) parts.push(`방어 +${it.def}`);
  if (it.hp) parts.push(`체력 +${it.hp}`);
  const sk = it.skills.map((s) => SKILLS[s].name).join(', ');
  return parts.join('  ') + (sk ? `${parts.length ? '\n' : ''}기술: ${sk}` : '');
}
