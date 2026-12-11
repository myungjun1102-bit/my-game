import { Rng, pick } from './rng';
import { addFear, gainMaterials, heal, playerStats, RunState } from './run';
import { MetaSave } from './save';
import { describeBag, dropGrade, payValue, treasureMats, withGrade } from './materials';
import { recipeById, recipeName, rollScroll } from './items';

/**
 * 이벤트 방 내용. 각 이벤트는 "받아들이기 / 지나치기" 두 갈래.
 * 새 이벤트는 이 배열에 추가하면 된다.
 */
export interface GameEvent {
  title: string;
  body: string;
  acceptLabel: string;
  /** 받아들였을 때 결과 문장을 돌려준다 */
  accept: (run: RunState, meta: MetaSave, rng: Rng) => string;
}

export const EVENTS: GameEvent[] = [
  {
    title: '잠긴 상자',
    body: '녹슨 상자가 있다. 억지로 열면 함정이 있을지도.',
    acceptLabel: '연다',
    accept: (run, _meta, rng) => {
      if (rng() < 0.6) {
        const bag = treasureMats(run.floor, rng);
        gainMaterials(run, bag);
        return `재료를 찾았다: ${describeBag(bag)}`;
      }
      const d = 6 + run.floor * 2;
      run.hp = Math.max(1, run.hp - d);
      return `함정! 체력 -${d}`;
    },
  },
  {
    title: '떠도는 치료사',
    body: '역병 의사가 재료를 받고 상처를 봐 주겠다고 한다.',
    acceptLabel: '재료를 낸다',
    accept: (run, meta) => {
      const cost = 4 + run.floor;
      if (!payValue(run.materials, cost)) return '재료가 모자라 거절당했다.';
      heal(run, meta, 0.5);
      return `재료(가치 ${cost})를 내고 체력을 크게 회복했다.`;
    },
  },
  {
    title: '피의 제단',
    body: '피를 바치면 힘을 준다는 제단이다.',
    acceptLabel: '피를 바친다',
    accept: (run, meta) => {
      const max = playerStats(run, meta).hp;
      const d = Math.round(max * 0.25);
      run.hp = Math.max(1, run.hp - d);
      run.bonusAtk += 2;
      return `체력 -${d}, 공격 +2 (이번 판 동안)`;
    },
  },
  {
    title: '쓰러진 원정대원',
    body: '먼저 올라온 원정대원이다. 품에 두루마리가 보인다. 눈을 마주치면 무서워질 것 같다.',
    acceptLabel: '두루마리를 챙긴다',
    accept: (run, meta, rng) => {
      addFear(run, 1);
      const id = rollScroll(rng, run.floor, [...meta.recipes, ...run.scrolls]);
      if (!id) {
        gainMaterials(run, { [withGrade('iron', dropGrade(run.floor, rng))]: 3 });
        return '두루마리는 이미 아는 내용이었다. 대신 쇳조각을 챙겼다. (공포 +1)';
      }
      run.scrolls.push(id);
      return `레시피 두루마리: ${recipeName(recipeById(id))} (탈출해야 등록, 공포 +1)`;
    },
  },
];

export function rollEvent(rng: Rng): GameEvent {
  return pick(rng, EVENTS);
}
