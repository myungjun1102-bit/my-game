import Phaser from 'phaser';
import { recipeById, recipeName } from '../logic/items';
import { bagWeight, describeBag } from '../logic/materials';
import { settleEscape } from '../logic/run';
import { saveMeta, state } from '../state';
import { button, COLORS, text, W } from '../ui';

type Outcome = 'escape' | 'death' | 'crash';

/** 판 결과: 탈출하면 재료는 마을 창고로, 두루마리는 대장간에 등록. 실패하면 둘 다 잃는다 (장비는 남음) */
export class ResultScene extends Phaser.Scene {
  constructor() {
    super('Result');
  }

  create(data: { outcome: Outcome }) {
    this.input.keyboard?.removeAllListeners();
    const run = state.run!;
    const meta = state.meta;
    const ok = data.outcome === 'escape';

    meta.runs += 1;
    meta.bestFloor = Math.max(meta.bestFloor, run.floor);
    const fresh = ok ? settleEscape(run, meta) : [];
    if (ok) meta.escapes += 1;
    if (ok && run.reachedSummit) meta.cures += 1;
    saveMeta();
    state.fallResume = null;

    const title = {
      escape: run.reachedSummit ? '공포의 근원을 쓰러뜨리고 무사히 착지했다!' : '무사히 착지했다!',
      death: '탑에서 쓰러졌다…',
      crash: '낙하산이 찢어져 추락했다…',
    }[data.outcome];

    text(this, W / 2, 80, title, 30, ok ? COLORS.good : COLORS.bad, 0.5);
    text(this, W / 2, 128, `도달한 층: ${run.floor}층`, 18, COLORS.text, 0.5);
    const mats = describeBag(run.materials);
    const scrolls = run.scrolls.map((id) => recipeName(recipeById(id)));
    const lines = ok
      ? [
          `가져온 재료 (${bagWeight(run.materials).toFixed(1)}kg): ${mats}`,
          fresh.length ? `새 레시피 등록: ${fresh.map((id) => recipeName(recipeById(id))).join(', ')}` : '새 레시피 없음',
        ]
      : [
          `잃은 재료: ${mats}`,
          scrolls.length ? `잃은 두루마리: ${scrolls.join(', ')}` : '',
          '장비는 마을에서 만든 것이라 그대로 남았다.',
        ];
    text(this, W / 2, 200, lines.filter(Boolean).join('\n'), 16, ok ? COLORS.gold : COLORS.dim, 0.5)
      .setAlign('center')
      .setWordWrapWidth(820);

    button(this, W / 2, 380, 260, 56, '마을로', () => {
      state.run = null;
      this.scene.start('Town');
    }, { key: 'SPACE', size: 20 });
  }
}
