import { BALANCE } from '../balance';
import { PartEffect } from './items';
import { MatId } from './materials';
import { Rng, pick } from './rng';

/**
 * 몬스터와 부위. 부위 3~4개 중 약점 1곳(피해 2배), 단단한 곳(0.5배)이 있을 수 있다.
 * 부위 효과: blind(눈: 적이 빗나감), slow(다리·날개: 적 게이지 느려짐), weaken(팔: 적 공격력 감소)
 */
export type Reaction = 'weak' | 'normal' | 'hard';
export type IntentKind = 'attack' | 'fear' | 'tear';

export interface Part {
  id: string;
  name: string;
  reaction: Reaction;
  effect?: PartEffect;
  /** 이 부위로 쓰러뜨리면 떨어지는 재료 */
  drop: MatId;
}

export interface Monster {
  id: string;
  name: string;
  parts: Part[];
  /** 어느 부위로 잡든 1개 더 떨어지는 재료 */
  baseDrop: MatId;
  /** 지능 높은 적: 같은 부위를 연달아 노리면 막고 반격 (정예는 항상) */
  smart?: boolean;
  /** 박자 간격(초): 이 몬스터의 템포. 평소엔 박자마다 몸을 들썩이고, 공격도 박자 위에 온다 */
  beat: number;
  /**
   * 공격 묶음 후보 (박자 위치). 마지막이 강타. 예: [1, 2, 3] = 쿵, 쿵, 쾅.
   * 0.5 단위는 반 박자 (엇박으로 들어오는 공격). 화면엔 타이밍 표시가 없고 준비 모션으로 읽는다.
   */
  phrases: number[][];
  /** 준비 모션: crouch(움츠렸다 튀어나옴) / raise(몸을 치켜들었다 내리침) / lean(뒤로 젖혔다 덮침) */
  motion: 'crouch' | 'raise' | 'lean';
  hpMult: number;
  atkMult: number;
  speed: number;
  /** 의도(다음 행동) 가중치 */
  intents: Record<IntentKind, number>;
  color: number;
  /** 같은 몬스터를 3번 쓰러뜨리면 열리는 설정 글 */
  lore: string;
  /** 3번 쓰러뜨리면 열리는 행동 패턴 설명 */
  pattern: string;
  /** 이 층부터 나온다 */
  minFloor: number;
  boss?: boolean;
}

export const MONSTERS: Monster[] = [
  {
    id: 'rat',
    name: '역병 쥐',
    parts: [
      { id: 'head', name: '머리', reaction: 'weak', drop: 'fang' },
      { id: 'body', name: '몸통', reaction: 'normal', drop: 'hide' },
      { id: 'leg', name: '다리', reaction: 'normal', effect: 'slow', drop: 'sinew' },
    ],
    baseDrop: 'hide',
    beat: 0.45,
    phrases: [[1, 2, 3], [1, 3], [1, 2, 3, 4]],
    motion: 'crouch',
    hpMult: 0.9,
    atkMult: 1,
    speed: 12,
    intents: { attack: 7, fear: 1, tear: 2 },
    color: 0x8a7a5a,
    lore: '탑 아래 마을에 처음 병을 옮긴 것들. 눈이 붉게 빛나는 쥐는 사람의 두려움을 먹고 자란다고 한다.',
    pattern: '주로 물어뜯는다. 가끔 낙하산 천을 갉는다. 빠르다.',
    minFloor: 1,
  },
  {
    id: 'soldier',
    name: '썩은 병사',
    parts: [
      { id: 'helm', name: '투구', reaction: 'hard', drop: 'iron' },
      { id: 'arm', name: '팔', reaction: 'weak', effect: 'weaken', drop: 'sinew' },
      { id: 'body', name: '몸통', reaction: 'normal', drop: 'iron' },
      { id: 'leg', name: '다리', reaction: 'normal', effect: 'slow', drop: 'bone' },
    ],
    baseDrop: 'bone',
    beat: 0.7,
    phrases: [[1, 2], [1, 2, 3]],
    motion: 'raise',
    hpMult: 1.2,
    atkMult: 1.1,
    speed: 8,
    intents: { attack: 8, fear: 2, tear: 0 },
    color: 0x5a6b4a,
    lore: '치료제를 찾아 먼저 올라간 원정대원. 투구 아래 얼굴은 이미 공포에 굳어 있다.',
    pattern: '느리지만 세게 친다. 낙하산은 건드리지 않는다. 팔을 노리면 약해진다.',
    minFloor: 1,
  },
  {
    id: 'crow',
    name: '송장 까마귀',
    parts: [
      { id: 'eye', name: '눈', reaction: 'weak', effect: 'blind', drop: 'lens' },
      { id: 'wing', name: '날개', reaction: 'normal', effect: 'slow', drop: 'feather' },
      { id: 'body', name: '몸통', reaction: 'normal', drop: 'bone' },
    ],
    baseDrop: 'feather',
    beat: 0.4,
    phrases: [[1, 2, 3, 4], [1, 1.5, 2, 3], [1, 3]],
    motion: 'raise',
    hpMult: 0.7,
    atkMult: 0.9,
    speed: 14,
    intents: { attack: 4, fear: 1, tear: 5 },
    color: 0x2a2a3a,
    lore: '탑 꼭대기에서 내려오는 바람을 타고 다닌다. 낙하산 천을 둥지 재료로 쓴다.',
    pattern: '낙하산을 자주 찢는다. 매우 빠르다. 눈이 약점.',
    minFloor: 2,
  },
  {
    id: 'doctor',
    name: '타락한 역병 의사',
    parts: [
      { id: 'mask', name: '부리 가면', reaction: 'hard', drop: 'vial' },
      { id: 'eye', name: '눈', reaction: 'weak', effect: 'blind', drop: 'lens' },
      { id: 'arm', name: '팔', reaction: 'normal', effect: 'weaken', drop: 'sinew' },
      { id: 'body', name: '몸통', reaction: 'normal', drop: 'hide' },
    ],
    baseDrop: 'vial',
    smart: true,
    beat: 0.6,
    phrases: [[1, 2, 3], [1, 2.5, 3.5], [1, 2, 2.5, 3.5]],
    motion: 'lean',
    hpMult: 1,
    atkMult: 1,
    speed: 9,
    intents: { attack: 4, fear: 5, tear: 1 },
    color: 0x3a2a2a,
    lore: '병을 고치러 탑에 들어갔다가 병 자체가 되었다. 가면 속 향초는 아직도 타고 있다.',
    pattern: '공포 공격을 자주 쓴다. 가면은 단단하고, 가면 틈의 눈이 약점.',
    minFloor: 3,
  },
  {
    id: 'gargoyle',
    name: '석상 가고일',
    parts: [
      { id: 'head', name: '머리', reaction: 'hard', drop: 'stone' },
      { id: 'wing', name: '날개', reaction: 'weak', effect: 'slow', drop: 'feather' },
      { id: 'arm', name: '팔', reaction: 'normal', effect: 'weaken', drop: 'iron' },
      { id: 'body', name: '몸통', reaction: 'hard', drop: 'stone' },
    ],
    baseDrop: 'stone',
    smart: true,
    beat: 0.85,
    phrases: [[1, 3], [1, 2, 3]],
    motion: 'raise',
    hpMult: 1.5,
    atkMult: 1.15,
    speed: 7,
    intents: { attack: 6, fear: 2, tear: 2 },
    color: 0x6a6a72,
    lore: '창문마다 앉아 있는 석상. 탈출하려는 자를 가장 먼저 알아챈다.',
    pattern: '단단하고 느리다. 금이 간 날개가 약점.',
    minFloor: 4,
  },
];

export const BOSSES: Record<number, Monster> = {
  5: {
    id: 'bellringer',
    name: '종지기',
    parts: [
      { id: 'head', name: '머리', reaction: 'normal', drop: 'bone' },
      { id: 'bell', name: '종', reaction: 'hard', drop: 'iron' },
      { id: 'arm', name: '종 치는 팔', reaction: 'weak', effect: 'weaken', drop: 'sinew' },
      { id: 'leg', name: '다리', reaction: 'normal', effect: 'slow', drop: 'bone' },
    ],
    baseDrop: 'core',
    smart: true,
    beat: 0.65,
    phrases: [[1, 2, 3], [1, 2, 3, 4, 5], [1, 1.5, 2, 3]],
    motion: 'raise',
    hpMult: 4,
    atkMult: 1.3,
    speed: 9,
    intents: { attack: 5, fear: 4, tear: 1 },
    color: 0x7a5a2a,
    lore: '탑의 한가운데서 공포의 종을 울린다. 종이 울릴 때마다 마을 사람들이 잠에서 비명을 지른다.',
    pattern: '종을 울려 공포를 크게 올린다. 종 치는 팔을 노리면 약해진다.',
    minFloor: 5,
    boss: true,
  },
  10: {
    id: 'source',
    name: '공포의 근원',
    parts: [
      { id: 'eye', name: '눈', reaction: 'weak', effect: 'blind', drop: 'lens' },
      { id: 'mouth', name: '입', reaction: 'normal', drop: 'fang' },
      { id: 'tendril', name: '촉수', reaction: 'normal', effect: 'weaken', drop: 'sinew' },
      { id: 'core', name: '심장', reaction: 'hard', drop: 'core' },
    ],
    baseDrop: 'core',
    smart: true,
    beat: 0.5,
    phrases: [[1, 2, 3], [1, 1.5, 2, 3, 4], [1, 2.5, 3, 4], [1, 2, 3, 4, 5, 6]],
    motion: 'lean',
    hpMult: 5,
    atkMult: 1.4,
    speed: 11,
    intents: { attack: 4, fear: 5, tear: 2 },
    color: 0x4a1a4a,
    lore: '공포 질병의 근원. 이것이 꾸는 악몽이 탑을 쌓아 올렸다.',
    pattern: '모든 행동을 쓴다. 공포가 높을수록 위험하다.',
    minFloor: 10,
    boss: true,
  },
};

export function allMonsters(): Monster[] {
  return [...MONSTERS, ...Object.values(BOSSES)];
}

export function monsterById(id: string): Monster | undefined {
  return allMonsters().find((m) => m.id === id);
}

export function rollMonster(rng: Rng, floor: number): Monster {
  return pick(
    rng,
    MONSTERS.filter((m) => floor >= m.minFloor),
  );
}

export function enemyBaseStats(floor: number, m: Monster, elite: boolean) {
  const e = BALANCE.enemy;
  const mult = elite ? e.eliteMult : 1;
  return {
    hp: Math.round(e.hpBase * Math.pow(e.hpGrowth, floor - 1) * m.hpMult * mult),
    atk: Math.round(e.atkBase * Math.pow(e.atkGrowth, floor - 1) * m.atkMult * mult * 10) / 10,
    def: 0,
    speed: m.speed,
  };
}
