import { BALANCE } from '../balance';
import { makeRng, Rng } from './rng';

/**
 * 층 지도 (2026-12-11 사용자 변경): 층 = 입구 홀 + 던전 3개.
 * - 홀에 문 3개. 문 위에 던전 성격 힌트(재료 많음·레시피 냄새·어두움 등)가 보인다.
 * - 던전은 방 3~4개가 일렬로 이어져 있고, 끝 방에 정예 또는 보물창고가 있다.
 * - 던전 2곳을 끝내면 홀의 위층 계단이 열린다. 보스 층은 홀에서 보스가 계단을 막고 있다.
 * - 방에 들어가면 항상 그 방 가운데에서 시작한다. 탈출구(창문·발코니·벽 틈)는 던전 안에 숨어 있다.
 * - 공포는 맵을 바꾸지 않는다. 시야와 정보가 줄어들 뿐이다 (FloorScene, RoomScene).
 */
export type ExitType = 'window' | 'balcony' | 'crack';
export const EXIT_LABEL: Record<ExitType, string> = { window: '창문', balcony: '발코니', crack: '벽 틈' };

export type ContentKind = 'start' | 'monster' | 'elite' | 'treasure' | 'vault' | 'rest' | 'shop' | 'event' | 'empty' | 'stairs' | 'boss';

export const CONTENT_LABEL: Record<ContentKind, string> = {
  start: '처음 방',
  monster: '몬스터',
  elite: '정예',
  treasure: '보물',
  vault: '보물창고',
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
  visited: boolean;
  /** 어느 던전의 방인지 (홀이면 null) */
  dungeon: number | null;
}

/** 던전 성격: 문 위에 힌트로 보인다 */
export type Trait = 'rich' | 'scroll' | 'dark' | 'beast' | 'calm';
export const TRAIT_LABEL: Record<Trait, string> = {
  rich: '재료 많음',
  scroll: '레시피 냄새',
  dark: '어두움',
  beast: '짐승 소리',
  calm: '고요함',
};
export const TRAIT_HINT: Record<Trait, string> = {
  rich: '보물과 재료가 많아 보인다',
  scroll: '오래된 서고 냄새. 끝에 레시피가 있을 것 같다',
  dark: '빛이 없다. 들어가면 공포 +1, 숨은 창이 많다',
  beast: '짐승 소리가 크다. 몬스터가 많다',
  calm: '조용하다. 쉴 곳이 있을 것 같다',
};

export interface Dungeon {
  id: number;
  trait: Trait;
  /** 방 번호 (입구부터 끝까지) */
  rooms: number[];
  /** 끝 방이 처리되면 클리어 */
  cleared: boolean;
  /** 클리어 보상(공포)을 이미 줬는지 */
  rewarded: boolean;
  entered: boolean;
}

export interface FloorMap {
  floor: number;
  rooms: Room[];
  current: number;
  bossFloor: boolean;
  bossDefeated: boolean;
  exitCount: number;
  dungeons: Dungeon[];
}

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

const TRAITS: Trait[] = ['rich', 'scroll', 'dark', 'beast', 'calm'];

function newRoom(id: number, width: number, dungeon: number | null): Room {
  return { id, width, doors: [], content: 'empty', done: false, contentX: 0, stairsX: null, exits: [], visited: false, dungeon };
}

export function generateFloor(seed: number, floor: number, floorsSinceExit: number): FloorMap {
  const rng = makeRng(seed ^ Math.imul(floor, 2654435761));
  const f = BALANCE.floor;
  const isBoss = (BALANCE.bossFloors as readonly number[]).includes(floor);

  // 입구 홀: 문 3개(왼쪽 둘, 오른쪽 하나), 계단은 오른쪽 끝
  const hall = newRoom(0, f.hallWidth, null);
  hall.content = isBoss ? 'boss' : 'start';
  hall.visited = true;
  hall.stairsX = hall.width - 170;
  if (isBoss) hall.contentX = Math.round((hall.width / 2 + hall.stairsX) / 2) + 40;
  const rooms: Room[] = [hall];

  const traits = [...TRAITS].sort(() => rng() - 0.5).slice(0, f.dungeons);
  const dungeons: Dungeon[] = traits.map((trait, d) => {
    const n = f.dungeonRoomsMin + Math.floor(rng() * (f.dungeonRoomsMax - f.dungeonRoomsMin + 1));
    const ids: number[] = [];
    for (let k = 0; k < n; k++) {
      const r = newRoom(rooms.length, Math.round(f.roomWidthMin + rng() * (f.roomWidthMax - f.roomWidthMin)), d);
      rooms.push(r);
      ids.push(r.id);
    }
    // 일렬로 잇기: 왼쪽 문 = 돌아가기(첫 방은 홀로), 오른쪽 문 = 다음 방
    hall.doors.push({ slot: 'mid', x: f.hallDoorX[d], to: ids[0] });
    ids.forEach((id, k) => {
      const r = rooms[id];
      r.doors.push({ slot: 'left', x: 70, to: k === 0 ? 0 : ids[k - 1] });
      if (k < ids.length - 1) r.doors.push({ slot: 'right', x: r.width - 70, to: ids[k + 1] });
    });
    // 내용물
    const w: Record<string, number> = { ...f.contentWeights };
    if (trait === 'rich') w.treasure *= 2.5;
    if (trait === 'beast') (w.monster *= 1.8), (w.empty *= 0.3);
    if (trait === 'calm') (w.monster *= 0.5), (w.rest *= 1.5);
    ids.slice(0, -1).forEach((id) => {
      rooms[id].content = weighted(rng, w as typeof f.contentWeights, (k) => floor >= f.contentMinFloor[k]);
    });
    if (trait === 'calm' && !ids.slice(0, -1).some((id) => rooms[id].content === 'rest')) rooms[ids[0]].content = 'rest';
    // 끝 방: 정예 또는 보물창고
    const last = rooms[ids[ids.length - 1]];
    last.content = trait === 'beast' ? 'elite' : trait === 'rich' ? 'vault' : rng() < f.eliteFinalChance ? 'elite' : 'vault';
    return { id: d, trait, rooms: ids, cleared: false, rewarded: false, entered: false };
  });
  if (floor === 1) {
    // 첫 층은 던전마다 첫 방에 쉬운 몬스터
    for (const d of dungeons) if (rooms[d.rooms[0]].content !== 'elite' && d.rooms.length > 1) rooms[d.rooms[0]].content = 'monster';
  }

  // 내용물 위치 (문·가운데와 겹치지 않게)
  const taken = (r: Room) => [r.width / 2, ...r.doors.map((d) => d.x), ...(r.stairsX ? [r.stairsX] : []), ...r.exits.map((e) => e.x)];
  const spot = (r: Room, gap = 110): number | null => {
    for (let t = 0; t < 40; t++) {
      const x = Math.round(130 + rng() * (r.width - 260));
      if (taken(r).every((o) => Math.abs(o - x) > gap) && (r.contentX === 0 || Math.abs(r.contentX - x) > gap)) return x;
    }
    return null;
  };
  for (const r of rooms) {
    if (r.dungeon !== null && r.content !== 'empty') r.contentX = spot(r) ?? Math.round(r.width / 2 + 200);
  }

  // 탈출구: 던전 안에 숨어 있다 (보스 층에도 던전에는 있을 수 있음). 어두운 던전은 하나 더
  const dungeonRooms = rooms.filter((r) => r.dungeon !== null);
  let exitCount = rollExitCount(rng);
  if (exitCount === 0 && floorsSinceExit + 1 >= f.exitGuaranteeEvery) exitCount = 1;
  const types: ExitType[] = ['window', 'balcony', 'crack'];
  const placeExit = (r: Room) => {
    const x = spot(r);
    if (x !== null) r.exits.push({ x, type: types[Math.floor(rng() * types.length)], revealed: false });
  };
  for (let i = 0; i < exitCount; i++) placeExit(dungeonRooms[Math.floor(rng() * dungeonRooms.length)]);
  const dark = dungeons.find((d) => d.trait === 'dark');
  if (dark) placeExit(rooms[dark.rooms[Math.floor(rng() * dark.rooms.length)]]);

  return { floor, rooms, current: 0, bossFloor: isBoss, bossDefeated: false, exitCount: rooms.reduce((s, r) => s + r.exits.length, 0), dungeons };
}

/** 위층 계단이 열렸는지: 보스 층은 보스 처치, 아니면 던전 N곳 클리어 */
export function stairsOpen(map: FloorMap): boolean {
  if (map.bossFloor) return map.bossDefeated;
  return clearedCount(map) >= BALANCE.floor.dungeonsToClear;
}

export function clearedCount(map: FloorMap): number {
  return map.dungeons.filter((d) => d.cleared).length;
}

/** 끝 방이 처리된 던전을 클리어로 표시하고, 새로 클리어된 던전을 돌려준다 */
export function updateCleared(map: FloorMap): Dungeon[] {
  const fresh: Dungeon[] = [];
  for (const d of map.dungeons) {
    const last = map.rooms[d.rooms[d.rooms.length - 1]];
    if (!d.cleared && last.done) d.cleared = true;
    if (d.cleared && !d.rewarded) {
      d.rewarded = true;
      fresh.push(d);
    }
  }
  return fresh;
}

export function dungeonOf(map: FloorMap, room: Room): Dungeon | null {
  return room.dungeon === null ? null : map.dungeons[room.dungeon];
}

/** 끝 방인지 */
export function isFinalRoom(map: FloorMap, room: Room): boolean {
  const d = dungeonOf(map, room);
  return !!d && d.rooms[d.rooms.length - 1] === room.id;
}

export function currentRoom(map: FloorMap): Room {
  return map.rooms[map.current];
}

/** 망루: 층에 들어서면 탈출구 몇 개를 미리 표시 */
export function applyWatchtower(map: FloorMap, level: number): void {
  if (level <= 0) return;
  const n = BALANCE.town.watchtowerReveal[level - 1];
  map.rooms.flatMap((r) => r.exits).slice(0, n).forEach((e) => (e.revealed = true));
}

/** 이 방에 탈출구가 표시돼 있는지 (문 표지에 보여 줌) */
export function knownExitIn(room: Room): boolean {
  return room.exits.some((e) => e.revealed);
}

/** 공포가 높을수록 탈출구가 더 가까이 가야 보인다 */
export function exitRevealDistance(fear: number): number {
  return BALANCE.floor.exitRevealDistance * Math.max(0.4, 1 - fear * BALANCE.fear.revealShrinkPerFear);
}

/** 공포에 따른 시야 반경 */
export function visionRadius(fear: number): number {
  const f = BALANCE.fear;
  return f.visionMax - ((f.visionMax - f.visionMin) * Math.min(fear, f.max)) / f.max;
}
