import { BALANCE } from '../balance';
import { Rng } from './rng';

/**
 * 방 종류 정의. 기획이 바뀌면 여기와 balance.ts 의 rooms 만 고치면 된다.
 * 방이 실제로 하는 일은 ClimbScene.enterRoom() 에서 kind 별로 처리한다.
 */
export type RoomKind = 'combat' | 'elite' | 'rest' | 'balcony' | 'shop' | 'event' | 'boss';

export interface RoomInfo {
  kind: RoomKind;
  label: string;
  hint: string;
  color: number;
}

export const ROOMS: Record<RoomKind, RoomInfo> = {
  combat: { kind: 'combat', label: '전투', hint: '적 1마리\n장비 3택1', color: 0x7a3434 },
  elite: { kind: 'elite', label: '정예', hint: '강한 적\n골드 2배 · 좋은 장비', color: 0xa04e24 },
  rest: { kind: 'rest', label: '휴식', hint: '체력 회복', color: 0x2f6b47 },
  balcony: { kind: 'balcony', label: '발코니', hint: '낙하산으로\n탈출할 수 있다', color: 0x2e5a86 },
  shop: { kind: 'shop', label: '상점', hint: '모은 골드로\n장비·회복 구매', color: 0x8a7428 },
  event: { kind: 'event', label: '이벤트', hint: '무슨 일이\n일어날지 모른다', color: 0x5b3f7a },
  boss: { kind: 'boss', label: '꼭대기', hint: '보스\n치료제가 있다', color: 0x6b2b6b },
};

type Pickable = Exclude<RoomKind, 'boss'>;

/**
 * 이번 층에 나올 문들. 같은 종류는 겹치지 않는다.
 * floorsSinceBalcony: 마지막으로 발코니 문이 나온 뒤 지난 층 수
 */
export function rollDoors(rng: Rng, floor: number, floorsSinceBalcony = 0): RoomKind[] {
  if (floor === BALANCE.bossFloor) return ['boss'];
  const cfg = BALANCE.rooms;
  let pool = (Object.keys(cfg.weights) as Pickable[]).filter(
    (k) => cfg.weights[k] > 0 && floor >= cfg.minFloor[k],
  );
  const doors: RoomKind[] = [];
  if (floorsSinceBalcony >= cfg.balconyGuaranteeEvery && pool.includes('balcony')) {
    doors.push('balcony');
    pool = pool.filter((k) => k !== 'balcony');
  }
  while (doors.length < cfg.doorsPerFloor && pool.length > 0) {
    const total = pool.reduce((s, k) => s + cfg.weights[k], 0);
    let r = rng() * total;
    let chosen = pool[pool.length - 1];
    for (const k of pool) {
      r -= cfg.weights[k];
      if (r <= 0) {
        chosen = k;
        break;
      }
    }
    doors.push(chosen);
    pool = pool.filter((k) => k !== chosen);
  }
  // 문 순서 섞기 (발코니가 늘 첫 번째에 오지 않게)
  for (let i = doors.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [doors[i], doors[j]] = [doors[j], doors[i]];
  }
  return doors;
}

export function enemyMultFor(kind: RoomKind): number {
  if (kind === 'elite') return BALANCE.rooms.eliteMult;
  if (kind === 'boss') return BALANCE.rooms.bossMult;
  return 1;
}
