import Phaser from 'phaser';
import { BALANCE, UpgradeId } from '../balance';
import { buyUpgrade, canBuy, defaultSave, resetSave, upgradeCost } from '../logic/save';
import { newRun } from '../logic/run';
import { saveMeta, state } from '../state';
import { button, COLORS, text, W } from '../ui';

/** 마을: 업그레이드를 사고 탑에 들어간다 */
export class TownScene extends Phaser.Scene {
  constructor() {
    super('Town');
  }

  create() {
    this.input.keyboard?.removeAllListeners();
    const m = state.meta;

    text(this, W / 2, 50, 'LAST CANOPY', 44, COLORS.gold, 0.5);
    text(this, W / 2, 92, '프로토타입 · 역병 마을', 16, COLORS.dim, 0.5);

    // 마을 상태: 치료제를 몇 번 가져왔는지에 따라 문구가 바뀜 (나중에 그림 3~4장으로)
    const villageLine =
      m.cures >= 3 ? '마을에 활기가 돌아왔다.' : m.cures >= 1 ? '몇몇 집에 불이 켜졌다.' : '마을은 아직 역병에 잠겨 있다.';
    text(this, W / 2, 130, villageLine, 18, COLORS.text, 0.5);

    text(this, 80, 180, `골드  ${m.gold}`, 26, COLORS.gold);
    text(
      this,
      80,
      222,
      `도전 ${m.runs}회 · 탈출 성공 ${m.escapes}회 · 치료제 ${m.cures}개 · 최고 ${m.bestFloor}층`,
      15,
      COLORS.dim,
    );

    text(this, 80, 270, '업그레이드', 20);
    const ids = Object.keys(BALANCE.upgrades) as UpgradeId[];
    ids.forEach((id, i) => {
      const u = BALANCE.upgrades[id];
      const lvl = m.upgrades[id];
      const maxed = lvl >= u.maxLevel;
      const label = maxed
        ? `${u.label}  (Lv ${lvl} · 최대)`
        : `${u.label}  (Lv ${lvl} → ${lvl + 1})  ${upgradeCost(id, lvl)}골드`;
      button(
        this,
        80 + 230,
        320 + i * 56,
        460,
        44,
        label,
        () => {
          if (buyUpgrade(m, id)) {
            saveMeta();
            this.scene.restart();
          }
        },
        { key: String(i + 1), enabled: canBuy(m, id), size: 16 },
      );
    });

    button(
      this,
      W - 190,
      340,
      260,
      90,
      '탑에 오르기',
      () => {
        state.run = newRun(m, Date.now() & 0xffffffff);
        this.scene.start('Climb');
      },
      { key: 'SPACE', size: 22, color: 0x3a2f1f },
    );

    text(
      this,
      W / 2,
      470,
      '규칙: 층마다 방(문)을 고르고, 발코니 방에서 낙하산으로 탈출할 수 있다. 10층 보스를 이기면 치료제!\n죽거나 낙하 중 낙하산이 찢어지면 모은 골드의 20%만 남는다. 적정 무게(15kg)를 넘으면 빨리 떨어지고 조작이 둔하다.',
      14,
      COLORS.dim,
      0.5,
    ).setAlign('center');

    button(
      this,
      W - 70,
      515,
      110,
      28,
      '기록 초기화',
      () => {
        resetSave();
        state.meta = defaultSave();
        this.scene.restart();
      },
      { size: 12 },
    );
  }
}
