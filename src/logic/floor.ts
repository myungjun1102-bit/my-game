import { BALANCE } from '../balance';
import { makeRng, Rng } from './rng';

/**
 * 층 지도: 방 여러 개가 문으로 이어져 있다. (옆에서 본 단면, 방마다 한 화면보다 조금 넓음)
 * - 층에 올라오거나 방에 들어가면 항상 그 방 가운데에서 시작한다.
 * - 문은 방의 왼쪽 끝·오른쪽 끝, 또는 그 사이 중간 어딘가(벽 문)에 있다.
 * - 방마다 몬스터·보물·휴식·상점·이벤트가 있거나 비어 있다. 계단은 한 방에만 있다.
 * - 탈출구(창문·발코니·벽 틈)는 층 전체에 0~2개 숨어 있고 가까이 가야 보인다.
 * - 공포가 높으면 가짜 창문이 생기고, 문이 엉뚱한 방으로 이어질 때가 있다.
 */
export type ExitType = 'window' | 'balcony' | 'crack';
export const EXIT_LABEL: Record<ExitType, string> = { window: '창문', balcony: '발코니', crack: '벽 틈' };

export type ContentKind = 'start' | 'monster' | 'elite' | 'treasure' | 'rest' | 'shop' | 'event' | 'empty' | 'stairs' | 'boss';

export const CONTENT_LABEL: Record<ContentKind, string> = {
  start: '처음 방',
  monster: '몬스터',
  elite: '정예',
  treasure: '보물',
  rest: '휴식',
  shop: '상점',
  event: '이벤트',
  empty: '빈 방',
  stairs: '계단',
  boss: '보스',
};

export type DoorSlot = 'left' | 'right' | 'mid';

export interface Door {
  slot: DoorSlot;
  x: number;
  /** 이어진 방 번호 */
  to: number;
}

export interface Exit {
  x: number;
  type: ExitType;
  revealed: boolean;
}

export interface FakeWindow {
  x: number;
  fearAt: number;
  opened: boolean;
  seen: boolean;
  marked: boolean;
}

export interface Room {
  id: number;
  width: number;
  doors: Door[];
  content: ContentKind;
  /** 몬스터를 쓰러뜨렸거나 보물을 열었거나 등 이미 처리함 */
  done: boolean;
  /** 내용물(몬스터·상자·모닥불 등) 위치 */
  contentX: number;
  /** 몬스터 방이면 어떤 몬스터인지 (처음 볼 때 정함) */
  monsterId?: string;
  /** 계단 방이면 계단 위치 */
  stairsX: number | null;
  exits: Exit[];
  fakes: FakeWindow[];
  visited: boolean;
}

export interface FloorMap {
  floor: number;
  rooms: Room[];
  current: number;
  bossFloor: boolean;
  bossDefeated: boolean;
  exitCount: number;
}

const OPPOSITE: Record<DoorSlot, DoorSlot> = { left: 'right', right: 'left', mid: 'mid' };

function weighted<K extends string>(rng: Rng, weights: Record<K, number>, allowed: (k: K) => boolean): K {
  const keys = (Object.keys(weights) as K[]).filter((k) => weights[k] > 0 && allowed(k));
  const total = keys.reduce((s, k) => s + weights[k], 0);
  let r = rng() * total;
  for (const k of keys) {
    r -= weights[k];
    if (r < 0) return k;
  }
  return keys[0];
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
  const rng = makeRng(seed ^ Math.imul(floor, 2654435761));
  const f = BALANCE.floor;
  const isBoss = (BALANCE.bossFloors as readonly number[]).includes(floor);
  const n = f.roomsMin + Math.floor(rng() * (f.roomsMax - f.roomsMin + 1));

  const rooms: Room[] = [];
  for (let i = 0; i < n; i++) {
    const width = Math.round(f.roomWidthMin + rng() * (f.roomWidthMax - f.roomWidthMin));
    rooms.push({ id: i, width, doors: [], content: 'empty', done: false, contentX: 0, stairsX: null, exits: [], fakes: [], visited: false });
  }

  // 방 잇기: 새 방을 빈 문 자리가 있는 기존 방에 붙인다 (나무 모양 + 가끔 고리)
  const depth: number[] = [0];
  const freeSlots = (r: Room) => (['left', 'right', 'mid'] as DoorSlot[]).filter((s) => !r.doors.some((d) => d.slot === s));
  const link = (a: Room, b: Room) => {
    const sa = freeSlots(a);
    const sb = freeSlots(b);
    if (!sa.length || !sb.length) return false;
    const slotA = sa[Math.floor(rng() * sa.length)];
    const slotB = sb.includes(OPPOSITE[slotA]) ? OPPOSITE[slotA] : sb[Math.floor(rng() * sb.length)];
    a.doors.push({ slot: slotA, x: 0, to: b.id });
    b.doors.push({ slot: slotB, x: 0, to: a.id });
    return true;
  };
  for (let i = 1; i < n; i++) {
    const candidates = rooms.slice(0, i).filter((r) => freeSlots(r).length > 0);
    const parent = candidates[Math.floor(rng() * candidates.length)];
    link(parent, rooms[i]);
    depth[i] = depth[parent.id] + 1;
  }
  if (n >= 5 && rng() < 0.4) {
    // 고리 하나 (같은 방으로 돌아오는 길)
    const a = rooms[1 + Math.floor(rng() * (n - 1))];
    const b = rooms.find((r) => r.id !== a.id && r.id !== 0 && !a.doors.some((d) => d.to === r.id) && freeSlots(r).length && freeSlots(a).length);
    if (b) link(a, b);
  }

  // 문 위치: 왼쪽 끝, 오른쪽 끝, 중간은 가운데(시작 위치)를 피한 어딘가
  for (const r of rooms) {
    for (const d of r.doors) {
      if (d.slot === 'left') d.x = 70;
      else if (d.slot === 'right') d.x = r.width - 70;
      else {
        const side = rng() < 0.5 ? -1 : 1;
        d.x = Math.round(r.width / 2 + side * (180 + rng() * (r.width / 2 - 330)));
      }
    }
  }

  // 계단 방: 처음 방에서 가장 먼 방
  const far = depth.indexOf(Math.max(...depth));
  const stairsRoom = rooms[far];
  stairsRoom.content = isBoss ? 'boss' : 'stairs';
  rooms[0].content = 'start';
  rooms[0].visited = true;

  for (const r of rooms) {
    if (r.id !== 0 && r.id !== far) {
      r.content = weighted(rng, f.contentWeights, (k) => floor >= f.contentMinFloor[k]);
    }
  }
  if (floor === 1) {
    // 첫 층은 첫 방 옆에 쉬운 몬스터 하나는 꼭
    const nb = rooms[rooms[0].doors[0].to];
    if (nb.id !== far) nb.content = 'monster';
  }

  // 내용물·계단 위치 (문·가운데와 겹치지 않게)
  const taken = (r: Room) => [r.width / 2, ...r.doors.map((d) => d.x), ...(r.stairsX ? [r.stairsX] : []), ...r.exits.map((e) => e.x), ...r.fakes.map((x) => x.x)];
  const spot = (r: Room, gap = 110): number | null => {
    for (let t = 0; t < 40; t++) {
      const x = Math.round(130 + rng() * (r.width - 260));
      if (taken(r).every((o) => Math.abs(o - x) > gap) && (r.contentX === 0 || Math.abs(r.contentX - x) > gap)) return x;
    }
    return null;
  };
  for (const r of rooms) {
    if (r.content === 'stairs' || r.content === 'boss') {
      r.stairsX = r.doors.some((d) => d.slot === 'right') ? 160 : r.width - 160;
      if (r.content === 'boss') r.contentX = Math.round((r.width / 2 + r.stairsX) / 2);
    } else if (r.content !== 'start' && r.content !== 'empty') {
      r.contentX = spot(r) ?? Math.round(r.width / 2 + 200);
    }
  }

  // 탈출구 (보스 층엔 없음)
  let exitCount = isBoss ? 0 : rollExitCount(rng);
  if (!isBoss && exitCount === 0 && floorsSinceExit + 1 >= f.exitGuaranteeEvery) exitCount = 1;
  const types: ExitType[] = ['window', 'balcony', 'crack'];
  for (let i = 0; i < exitCount; i++) {
    const r = rooms[1 + Math.floor(rng() * (n - 1))];
    const x = spot(r);
    if (x !== null) r.exits.push({ x, type: types[Math.floor(rng() * types.length)], revealed: false });
  }
  if (!isBoss) {
    for (const fearAt of BALANCE.fear.fakeWindowAt) {
      const r = rooms[Math.floor(rng() * n)];
      const x = spot(r);
      if (x !== null) r.fakes.push({ x, fearAt, opened: false, seen: false, marked: false });
    }
  }
  return { floor, rooms, current: 0, bossFloor: isBoss, bossDefeated: false, exitCount: rooms.reduce((s, r) => s + r.exits.length, 0) };
}

export function currentRoom(map: FloorMap): Room {
  return map.rooms[map.current];
}

/** 망루: 층에 들어서면 탈출구 몇 개를 미리 표시 (3단계는 가짜 창문도 표시) */
export function applyWatchtower(map: FloorMap, level: number): void {
  if (level <= 0) return;
  const n = BALANCE.town.watchtowerReveal[level - 1];
  map.rooms.flatMap((r) => r.exits).slice(0, n).forEach((e) => (e.revealed = true));
  if (level >= 3) map.rooms.forEach((r) => r.fakes.forEach((f) => (f.marked = true)));
}

/** 이 방에 탈출구가 표시돼 있는지 (문 표지에 보여 줌) */
export function knownExitIn(room: Room): boolean {
  return room.exits.some((e) => e.revealed);
}

/** 문을 지나면 실제로 어느 방에 도착하는지. 공포가 높으면 엉뚱한 방으로 이어질 때가 있다 */
export function resolveDoor(map: FloorMap, door: Door, fear: number, rng: () => number): number {
  const f = BALANCE.fear;
  if (fear >= f.doorShuffleAt && rng() < f.doorShuffleChance) {
    const others = map.rooms.filter((r) => r.id !== map.current && r.id !== door.to);
    if (others.length) return others[Math.floor(rng() * others.length)].id;
  }
  return door.to;
}

/** 공포에 따른 시야 반경 */
export function visionRadius(fear: number): number {
  const f = BALANCE.fear;
  return f.visionMax - ((f.visionMax - f.visionMin) * Math.min(fear, f.max)) / f.max;
}
