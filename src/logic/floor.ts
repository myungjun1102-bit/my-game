import { BALANCE } from '../balance';
import { makeRng, Rng } from './rng';
import { RoomKind } from './rooms';

/**
 * 층 지도: 옆에서 본 가로로 긴 단면.
 * 좌우로 걸으며 문(방)에 들어가고, 오른쪽 끝 계단으로 다음 층에 오른다.
 * 탈출구(창문·발코니·벽 틈)는 0~2개 숨어 있고 가까이 가야 보인다.
 * 공포가 높으면 가짜 창문이 생기고 문 표지가 뒤섞인다 (지도 구조 자체는 그대로).
 */
export type ExitType = 'window' | 'balcony' | 'crack';

export const EXIT_LABEL: Record<ExitType, string> = { window: '창문', balcony: '발코니', crack: '벽 틈' };

export interface Door {
  x: number;
  kind: RoomKind;
  used: boolean;
}

export interface Exit {
  x: number;
  type: ExitType;
  revealed: boolean;
}

export interface FakeWindow {
  x: number;
  /** 이 공포 이상일 때만 나타난다 */
  fearAt: number;
  opened: boolean;
  /** 이미 눈에 띈 적 있음 (진짜 창문처럼 보임) */
  seen: boolean;
  /** 망루 3단계: 가짜인 걸 안다 */
  marked: boolean;
}

export interface FloorMap {
  floor: number;
  width: number;
  doors: Door[];
  exits: Exit[];
  fakes: FakeWindow[];
  stairsX: number;
  /** 보스 층: 보스를 이겨야 계단이 열린다 */
  bossFloor: boolean;
  bossDefeated: boolean;
}

const ROOM_SPACING = 330;
const START = 140;

function weightedRoom(rng: Rng, floor: number): RoomKind {
  const f = BALANCE.floor;
  const kinds = (Object.keys(f.roomWeights) as (keyof typeof f.roomWeights)[]).filter((k) => floor >= f.roomMinFloor[k]);
  const total = kinds.reduce((s, k) => s + f.roomWeights[k], 0);
  let r = rng() * total;
  for (const k of kinds) {
    r -= f.roomWeights[k];
    if (r < 0) return k;
  }
  return 'combat';
}

function rollExitCount(rng: Rng): number {
  const ch = BALANCE.floor.exitChances;
  let r = rng();
  for (let i = 0; i < ch.length; i++) {
    r -= ch[i];
    if (r < 0) return i;
  }
  return 0;
}

export function generateFloor(seed: number, floor: number, floorsSinceExit: number): FloorMap {
  const rng = makeRng(seed ^ (floor * 2654435761));
  const f = BALANCE.floor;
  const isBoss = (BALANCE.bossFloors as readonly number[]).includes(floor);

  let kinds: RoomKind[];
  if (isBoss) {
    kinds = ['rest', 'boss'];
  } else {
    const n = f.roomsMin + Math.floor(rng() * (f.roomsMax - f.roomsMin + 1));
    kinds = [];
    for (let i = 0; i < n; i++) kinds.push(weightedRoom(rng, floor));
    // 첫 층 첫 방은 쉬운 전투
    if (floor === 1) kinds[0] = 'combat';
  }

  const doors: Door[] = kinds.map((kind, i) => ({
    x: START + 220 + i * ROOM_SPACING + Math.round((rng() - 0.5) * 80),
    kind,
    used: false,
  }));
  const width = doors[doors.length - 1].x + 420;
  const stairsX = width - 120;

  // 탈출구: 문과 겹치지 않는 자리
  let exitCount = isBoss ? 0 : rollExitCount(rng);
  if (!isBoss && exitCount === 0 && floorsSinceExit + 1 >= f.exitGuaranteeEvery) exitCount = 1;
  const taken = [...doors.map((d) => d.x), stairsX, START];
  const freeSpot = () => {
    for (let t = 0; t < 40; t++) {
      const x = Math.round(START + 120 + rng() * (width - START - 300));
      if (taken.every((o) => Math.abs(o - x) > 110)) {
        taken.push(x);
        return x;
      }
    }
    return null;
  };
  const types: ExitType[] = ['window', 'balcony', 'crack'];
  const exits: Exit[] = [];
  for (let i = 0; i < exitCount; i++) {
    const x = freeSpot();
    if (x !== null) exits.push({ x, type: types[Math.floor(rng() * types.length)], revealed: false });
  }
  const fakes: FakeWindow[] = [];
  if (!isBoss) {
    for (const fearAt of BALANCE.fear.fakeWindowAt) {
      const x = freeSpot();
      if (x !== null) fakes.push({ x, fearAt, opened: false, seen: false, marked: false });
    }
  }
  return { floor, width, doors, exits, fakes, stairsX, bossFloor: isBoss, bossDefeated: false };
}

/** 망루: 층에 들어서면 탈출구 몇 개를 미리 표시 (3단계는 가짜 창문도 표시) */
export function applyWatchtower(map: FloorMap, level: number): void {
  if (level <= 0) return;
  const n = BALANCE.town.watchtowerReveal[level - 1];
  map.exits.slice(0, n).forEach((e) => (e.revealed = true));
  if (level >= 3) map.fakes.forEach((f) => (f.marked = true));
}

/** 공포가 높으면 문 표지가 뒤섞여 보인다 (문마다 고정된 가짜 표지) */
export function shownDoorKind(map: FloorMap, index: number, fear: number): RoomKind | '?' {
  const d = map.doors[index];
  if (fear < BALANCE.fear.doorShuffleAt || d.kind === 'boss') return d.kind;
  const others = map.doors.map((x) => x.kind).filter((k) => k !== 'boss');
  // 다른 문의 표지와 섞는다 (문 순서를 한 칸 돌림)
  const shifted = others[(index + 1) % others.length];
  return shifted === d.kind && others.length > 1 ? '?' : shifted;
}

/** 공포에 따른 시야 반경 */
export function visionRadius(fear: number): number {
  const f = BALANCE.fear;
  return f.visionMax - ((f.visionMax - f.visionMin) * Math.min(fear, f.max)) / f.max;
}
