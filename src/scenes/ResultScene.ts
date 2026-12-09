import Phaser from 'phaser';
import { escapeReward, failReward } from '../logic/run';
import { saveMeta, state } from '../state';
import { button, COLORS, text, W } from '../ui';

type Outcome = 'escape' | 'death' | 'crash';

/** 판 결과: 골드를 정산하고 마을로 돌아간다 */
export class ResultScene extends Phaser.Scene {
  constructor() {
    super('Result');
  }

  create(data: { outcome: Outcome }) {
    this.input.keyboard?.removeAllListeners();
    const run = state.run!;
    const meta = state.meta;
    const ok = data.outcome === 'escape';
    const reward = ok ? escapeReward(run) : failReward(run);

    meta.runs += 1;
    meta.gold += reward;
    meta.bestFloor = Math.max(meta.bestFloor, run.floor);
    if (ok) meta.escapes += 1;
    if (ok && run.reachedSummit) meta.cures += 1;
    saveMeta();
    state.run = null;
    state.fallResume = null;

    const title = {
      escape: run.reachedSummit ? '치료제를 가지고 무사히 착지했다!' : '무사히 착지했다!',
      death: '탑에서 쓰러졌다…',
      crash: '낙하산이 찢어져 추락했다…',
    }[data.outcome];

    text(this, W / 2, 140, title, 32, ok ? COLORS.good : COLORS.bad, 0.5);
    text(this, W / 2, 200, `도달한 층: ${run.floor}층`, 20, COLORS.text, 0.5);
    text(
      this,
      W / 2,
      240,
      ok ? `가져온 골드 ${reward} (모은 골드 + 장비 값)` : `건진 골드 ${reward} (모은 골드의 일부)`,
      20,
      COLORS.gold,
      0.5,
    );
    text(this, W / 2, 280, `보유 골드 ${meta.gold}`, 18, COLORS.dim, 0.5);

    button(this, W / 2, 380, 260, 56, '마을로', () => this.scene.start('Town'), { key: 'SPACE', size: 20 });
  }
}
