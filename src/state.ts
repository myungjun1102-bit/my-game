import { loadSave, MetaSave, writeSave } from './logic/save';
import { RunState } from './logic/run';

/**
 * 씬끼리 공유하는 상태. (웹으로 치면 전역 스토어)
 * meta: 영구 저장되는 것, run: 이번 판
 */
/** 히든 방에 들렀다가 낙하를 이어갈 때 쓰는 값 */
export interface FallResume {
  traveled: number;
  durability: number;
}

export const state: { meta: MetaSave; run: RunState | null; fallResume: FallResume | null } = {
  meta: loadSave(),
  run: null,
  fallResume: null,
};

export function saveMeta(): void {
  writeSave(state.meta);
}
