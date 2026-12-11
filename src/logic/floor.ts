import { BALANCE } from '../balance';
import { makeRng, Rng } from './rng';

/**
 * 층 지도 (2026-12-11 사용자 변경): 층 = 입구 홀 + 던전 3개.
 * - 홀에 문 3개. 문 위에 던전 성격 힌트(재료 많음·레시피 냄새·어두움 등)가 보인다.
 * - 던전은 방 6~8개가 문·사다리로 갈라진 작은 지도(갈림길·막다른 곳). 가장 깊은 방에 정예 또는 보물창고.
 *   방 종류: 몬스터·정예·보물·잠긴 방(던전 안 열쇠)·함정·휴식·상인·이벤트·탈출 방. 들어가기 전엔 모른다.
 * - 던전 2곳을 끝내면 홀의 위층 계단이 열린다. 보스 층은 홀에서 보스가 계단을 막고 있다.
 * - 방에 들어가면 항상 그 방 가운데에서 시작한다. 탈출구(창문·발코니·벽 틈)는 던전 안에 숨어 있다.
 * - 공포는 맵을 바꾸지 않는다. 시야와 정보가 줄어들 뿐이다 (FloorScene, RoomScene).
 */
export type ExitType = 'window' | 'balcony' | 'crack';
export const EXIT_LABEL: Record<ExitType, string> = { window: '창문', balcony: '발코니', crack: '벽 틈' };

export type ContentKind =
  | 'start'
  | 'monster'
  | 'elite'
  | 'treasure'
  | 'vault'
  | 'locked'
  | 'trap'
  | 'exitroom'
  | 'rest'
  | 'shop'
  | 'event'
  | 'empty'
  | 'stairs'
  | 'boss';

export const CONTENT_LABEL: Record<ContentKind, string> = {
  start: '처음 방',
  monster: '몬스터',
  elite: '정예',
  treasure: '보물',
  vault: '보물창고',
  locked: '잠긴 방',
  trap: '함정',
  exitroom: '탈출 방',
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
  /** 이 방에 떨어진 열쇠 위치 (잠긴 방 열쇠) */
  keyX: number | null;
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
  /** 방 번호 (rooms[0] = 입구) */
  rooms: number[];
  /** 가장 깊은 방 (정예 또는 보물창고). 처리하면 클리어 */
  final: number;
  /** 잠긴 방과, 열쇠를 주웠는지 */
  locked: number | null;
  hasKey: boolean;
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
  return { id, width, doors: [], content: 'empty', done: false, contentX: 0, stairsX: null, exits: [], visited: false, dungeon, keyX: null };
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
  const freeSlots = (r: Room) => (['left', 'right', 'mid'] as DoorSlot[]).filter((sl) => !r.doors.some((d) => d.slot === sl));
  const OPP: Record<DoorSlot, DoorSlot> = { left: 'right', right: 'left', mid: 'mid' };
  const link = (a: Room, b: Room, slotA?: DoorSlot) => {
    const sa = freeSlots(a);
    const sb = freeSlots(b);
    const A = slotA ?? sa[Math.floor(rng() * sa.length)];
    const B = sb.includes(OPP[A]) ? OPP[A] : sb[Math.floor(rng() * sb.length)];
    a.doors.push({ slot: A, x: 0, to: b.id });
    b.doors.push({ slot: B, x: 0, to: a.id });
  };

  const dungeons: Dungeon[] = traits.map((trait, d) => {
    const n = f.dungeonRoomsMin + Math.floor(rng() * (f.dungeonRoomsMax - f.dungeonRoomsMin + 1));
    const ids: number[] = [];
    for (let k = 0; k < n; k++) {
      const r = newRoom(rooms.length, Math.round(f.roomWidthMin + rng() * (f.roomWidthMax - f.roomWidthMin)), d);
      rooms.push(r);
      ids.push(r.id);
    }
    const dr = ids.map((id) => rooms[id]);
    // 입구: 왼쪽 문 = 홀로 돌아가기
    hall.doors.push({ slot: 'mid', x: f.hallDoorX[d], to: ids[0] });
    dr[0].doors.push({ slot: 'left', x: 70, to: 0 });
    // 갈림길 지도: 새 방을 빈 문 자리가 있는 방에 붙인다 (나무 모양 → 갈림길·막다른 곳). 가운데 문 = 사다리
    const depth = [0];
    for (let k = 1; k < n; k++) {
      const cands = dr.slice(0, k).filter((r) => freeSlots(r).length > 0);
      const parent = cands[Math.floor(rng() * cands.length)];
      link(parent, dr[k]);
      depth[k] = depth[dr.indexOf(parent)] + 1;
    }
    // 가장 깊은 방 = 끝 방
    const finalIdx = depth.indexOf(Math.max(...depth));
    const final = dr[finalIdx];
    final.content = trait === 'beast' ? 'elite' : trait === 'rich' ? 'vault' : rng() < f.eliteFinalChance ? 'elite' : 'vault';

    // 막다른 방(문 1개, 입구·끝 방 제외) 하나를 잠긴 방으로
    const deadEnds = dr.filter((r, k) => k !== 0 && r !== final && r.doors.length === 1);
    let locked: number | null = null;
    if (deadEnds.length && rng() < f.lockedChance) {
      const lr = deadEnds[Math.floor(rng() * deadEnds.length)];
      lr.content = 'locked';
      locked = lr.id;
    }

    // 나머지 방 내용물
    const w: Record<string, number> = { ...f.contentWeights };
    if (trait === 'rich') w.treasure *= 2.5;
    if (trait === 'beast') (w.monster *= 1.8), (w.empty *= 0.3);
    if (trait === 'calm') (w.monster *= 0.5), (w.rest *= 1.5), (w.trap *= 0.5);
    const rest = dr.filter((r) => r !== final && r.id !== locked);
    rest.forEach((r) => (r.content = weighted(rng, w as typeof f.contentWeights, (k) => floor >= f.contentMinFloor[k])));
    if (trait === 'calm' && !rest.some((r) => r.content === 'rest')) rest[rest.length - 1].content = 'rest';
    if (floor === 1 && dr[0].content !== 'monster') dr[0].content = 'monster';

    // 열쇠: 잠긴 방이 아닌 다른 방 어딘가
    if (locked !== null) {
      const holders = rest.filter((r) => r.id !== ids[0] || rest.length === 1);
      holders[Math.floor(rng() * holders.length)].keyX = -1;
    }
    return { id: d, trait, rooms: ids, final: final.id, locked, hasKey: false, cleared: false, rewarded: false, entered: false };
  });

  // 문 위치: 왼쪽 끝, 오른쪽 끝, 가운데 문(사다리)은 가운데(시작 위치)를 피한 어딘가
  for (const r of rooms) {
    if (r.dungeon === null) continue;
    for (const d of r.doors) {
      if (d.slot === 'left') d.x = 70;
      else if (d.slot === 'right') d.x = r.width - 70;
      else d.x = Math.round(r.width / 2 + (rng() < 0.5 ? -1 : 1) * (180 + rng() * (r.width / 2 - 330)));
    }
  }

  // 탈출 방: 층마다 0~2개 (없던 층 다음엔 1개 보장), 어두운 던전엔 하나 더
  const types: ExitType[] = ['window', 'balcony', 'crack'];
  const canBeExit = (r: Room) => r.dungeon !== null && !['elite', 'vault', 'locked', 'exitroom'].includes(r.content) && r.id !== dungeons[r.dungeon].rooms[0];
  const makeExitRoom = (pool: Room[]) => {
    const c = pool.filter(canBeExit);
    if (!c.length) return;
    const r = c[Math.floor(rng() * c.length)];
    r.content = 'exitroom';
    r.exits.push({ x: 0, type: types[Math.floor(rng() * types.length)], revealed: false });
  };
  let exitCount = rollExitCount(rng);
  if (exitCount === 0 && floorsSinceExit + 1 >= f.exitGuaranteeEvery) exitCount = 1;
  for (let i = 0; i < exitCount; i++) makeExitRoom(rooms);
  const dark = dungeons.find((d) => d.trait === 'dark');
  if (dark) makeExitRoom(dark.rooms.map((id) => rooms[id]));

  // 내용물·열쇠·탈출구 위치 (문·가운데와 겹치지 않게)
  const taken = (r: Room) => [r.width / 2, ...r.doors.map((d) => d.x), ...r.exits.map((e) => e.x).filter((x) => x > 0)];
  const spot = (r: Room, gap = 110): number => {
    for (let t = 0; t < 60; t++) {
      // 문 앞에서 시작하므로 몬스터·함정은 문에서 더 떨어뜨린다
      const doorGap = ['monster', 'elite', 'trap'].includes(r.content) ? f.dangerDoorGap : gap;
      const x = Math.round(130 + rng() * (r.width - 260));
      const others = [...taken(r), ...(r.contentX ? [r.contentX] : []), ...(r.keyX && r.keyX > 0 ? [r.keyX] : [])];
      if (others.every((o) => Math.abs(o - x) > gap) && r.doors.every((d) => Math.abs(d.x - x) > doorGap)) return x;
    }
    return Math.round(r.width / 2 + 200);
  };
  for (const r of rooms) {
    if (r.dungeon === null) continue;
    if (!['empty', 'exitroom'].includes(r.content)) r.contentX = spot(r);
    for (const e of r.exits) e.x = spot(r);
    if (r.keyX === -1) r.keyX = spot(r, 80);
  }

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
    if (!d.cleared && map.rooms[d.final].done) d.cleared = true;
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
  return !!d && d.final === room.id;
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

/** 문으로 들어오면, 지나온 방으로 이어진 문 바로 앞(방 안쪽)에서 시작한다 */
export function arrivalX(room: Room, fromId: number): number {
  const door = room.doors.find((d) => d.to === fromId);
  if (!door) return room.width / 2;
  const inward = door.x < room.width / 2 ? 1 : -1;
  return door.x + inward * BALANCE.floor.arriveOffset;
}

export interface MapNode {
  id: number;
  col: number;
  row: number;
  /** 가 봤거나(true) 문만 봤거나(false) */
  visited: boolean;
}

/**
 * 미니맵: 지금 던전의 방을 나무 모양으로 펼친다 (입구가 왼쪽, 깊을수록 오른쪽).
 * 가 본 방과, 가 본 방에 문이 있는 방(아직 모르는 방 = ?)만 보인다. 홀은 맨 왼쪽.
 * 홀에 있으면 홀과 던전 입구 3개를 보여 준다.
 */
export function minimapLayout(map: FloorMap, room: Room): { nodes: MapNode[]; edges: [number, number][] } {
  const nodes: MapNode[] = [];
  const edges: [number, number][] = [];
  const known = (id: number) => map.rooms[id].visited || map.rooms[id].doors.some((d) => map.rooms[d.to].visited);
  if (room.dungeon === null) {
    nodes.push({ id: 0, col: 0, row: (map.dungeons.length - 1) / 2, visited: true });
    map.dungeons.forEach((d, i) => {
      nodes.push({ id: d.rooms[0], col: 1, row: i, visited: map.rooms[d.rooms[0]].visited });
      edges.push([0, d.rooms[0]]);
    });
    return { nodes, edges };
  }
  const dg = map.dungeons[room.dungeon];
  const entry = dg.rooms[0];
  let leaf = 0;
  // 깊이 우선으로 잎에 줄 번호를 주고, 부모는 자식들 가운데에 둔다
  const place = (id: number, parent: number, depth: number): number => {
    const kids = map.rooms[id].doors.map((d) => d.to).filter((to) => to !== parent && to !== 0 && known(to));
    const childRows = map.rooms[id].visited ? kids.map((k) => place(k, id, depth + 1)) : [];
    const row = childRows.length ? (childRows[0] + childRows[childRows.length - 1]) / 2 : leaf++;
    nodes.push({ id, col: depth, row, visited: map.rooms[id].visited });
    if (parent >= 0) edges.push([parent, id]);
    return row;
  };
  const entryRow = place(entry, 0, 1);
  nodes.push({ id: 0, col: 0, row: entryRow, visited: true });
  edges.push([0, entry]);
  return { nodes, edges };
}
