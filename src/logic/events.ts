import { Rng, pick } from './rng';
import { RunState, heal, playerStats } from './run';
import { MetaSave } from './save';
import { rollItemChoices } from './items';
import { equip } from './run';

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
        const g = 15 * run.floor;
        run.gold += g;
        return `골드 ${g}을(를) 찾았다!`;
      }
      const d = 6 + run.floor * 2;
      run.hp = Math.max(1, run.hp - d);
      return `함정! 체력 -${d}`;
    },
  },
  {
    title: '떠도는 치료사',
    body: '역병 의사가 골드를 받고 상처를 봐 주겠다고 한다.',
    acceptLabel: '골드를 낸다',
    accept: (run, meta) => {
      const cost = 6 * run.floor;
      if (run.gold < cost) return '골드가 모자라 거절당했다.';
      run.gold -= cost;
      heal(run, meta, 0.5);
      return `골드 ${cost}을(를) 내고 체력을 크게 회복했다.`;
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
    body: '먼저 올라온 원정대원의 짐이다. 무거워 보인다.',
    acceptLabel: '챙긴다',
    accept: (run, meta, rng) => {
      const [it] = rollItemChoices(rng, run.floor + 1, 1);
      const heavy = { ...it, weight: it.weight + 3, name: `${it.name}(낡음)` };
      equip(run, meta, heavy);
      return `${heavy.name}을(를) 장착했다. 무게 ${heavy.weight}`;
    },
  },
];

export function rollEvent(rng: Rng): GameEvent {
  return pick(rng, EVENTS);
}
