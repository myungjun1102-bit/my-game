/**
 * 층 안의 방(문) 종류. 방이 실제로 하는 일은 RoomScene 에서 kind 별로 처리한다.
 * 탈출구(창문·발코니·벽 틈)는 방이 아니라 층 지도에 숨어 있다 (floor.ts).
 */
export type RoomKind = 'combat' | 'elite' | 'rest' | 'shop' | 'event' | 'boss';

export interface RoomInfo {
  kind: RoomKind;
  label: string;
  color: number;
}

export const ROOMS: Record<RoomKind, RoomInfo> = {
  combat: { kind: 'combat', label: '전투', color: 0x7a3434 },
  elite: { kind: 'elite', label: '정예', color: 0xa04e24 },
  rest: { kind: 'rest', label: '휴식', color: 0x2f6b47 },
  shop: { kind: 'shop', label: '상점', color: 0x8a7428 },
  event: { kind: 'event', label: '이벤트', color: 0x5b3f7a },
  boss: { kind: 'boss', label: '보스', color: 0x6b2b6b },
};
