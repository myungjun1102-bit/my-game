import Phaser from 'phaser';
import { EquipSlot } from '../logic/items';
import { escapeReward, failReward } from '../logic/run';
import { saveMeta, state } from '../state';
import { button, COLORS, NUM_KEYS, text, W } from '../ui';

type Outcome = 'escape' | 'death' | 'crash';

/** 판 결과: 금화를 정산하고, 실패했다면 장비 1개를 마을 창고에 맡긴 뒤 마을로 */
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
    state.fallResume = null;

    const title = {
      escape: run.reachedSummit ? '치료제를 가지고 무사히 착지했다!' : '무사히 착지했다!',
      death: '탑에서 쓰러졌다…',
      crash: '낙하산이 찢어져 추락했다…',
    }[data.outcome];

    text(this, W / 2, 90, title, 30, ok ? COLORS.good : COLORS.bad, 0.5);
    text(this, W / 2, 140, `도달한 층: ${run.floor}층`, 18, COLORS.text, 0.5);
    text(
      this,
      W / 2,
      172,
      ok ? `가져온 금화 ${reward} (모은 금화 + 장비 값)` : `건진 금화 ${reward} (모은 금화의 일부)`,
      18,
      COLORS.gold,
      0.5,
    );
    text(this, W / 2, 202, `보유 금화 ${meta.gold}`, 16, COLORS.dim, 0.5);

    const toTown = () => {
      state.run = null;
      this.scene.start('Town');
    };

    const gear = (Object.entries(run.equipment) as [EquipSlot, NonNullable<(typeof run.equipment)[EquipSlot]>][]).filter(
      ([, it]) => it,
    );
    if (!ok && gear.length > 0) {
      // 사망·추락: 장비 1개만 마을 창고로 (다음 판 시작 장비)
      text(this, W / 2, 260, '장비 하나만 마을 창고로 보낼 수 있다. 다음 판에 들고 시작한다.', 16, COLORS.text, 0.5);
      gear.forEach(([, it], i) => {
        button(this, W / 2 + (i - (gear.length - 1) / 2) * 200, 340, 185, 64, `${it.name}\n${it.weight}kg`, () => {
          meta.storage = it;
          saveMeta();
          toTown();
        }, { key: NUM_KEYS[i], size: 14 });
      });
      button(this, W / 2, 440, 240, 44, '아무것도 안 맡김', toTown, { key: 'ESC', size: 15 });
      return;
    }
    button(this, W / 2, 380, 260, 56, '마을로', toTown, { key: 'SPACE', size: 20 });
  }
}
