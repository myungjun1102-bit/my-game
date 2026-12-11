import Phaser from 'phaser';
import { BALANCE } from './balance';
import { SLOT_LABEL, EquipSlot } from './logic/items';
import { bagWeight } from './logic/materials';
import { canopyInfo, maxDeployWeight, playerStats, RunState, totalWeight } from './logic/run';
import { state } from './state';
import { COLORS, H, text, W } from './ui';

/** 탑 안에서 늘 보이는 정보 줄 (위: 상태, 아래: 장비). 카메라가 움직여도 고정 */
export function drawRunHud(scene: Phaser.Scene, c: Phaser.GameObjects.Container, run: RunState) {
  c.removeAll(true);
  const s = playerStats(run, state.meta);
  const add = <T extends Phaser.GameObjects.GameObject>(o: T) => (c.add(o), o);
  const cn = canopyInfo(run.canopy);

  add(scene.add.rectangle(0, 0, W, 56, 0x0d0c12).setOrigin(0));
  add(text(scene, 14, 14, `${run.floor}층 / ${BALANCE.floors}`, 22, COLORS.gold));

  add(text(scene, 150, 6, '체력', 12, COLORS.dim));
  add(scene.add.rectangle(150, 34, 150, 14, 0x000000).setOrigin(0, 0.5).setStrokeStyle(1, 0x555555));
  add(scene.add.rectangle(151, 34, 148 * Phaser.Math.Clamp(run.hp / s.hp, 0, 1), 12, 0x4caf50).setOrigin(0, 0.5));
  add(text(scene, 225, 34, `${run.hp} / ${s.hp}`, 12, '#fff', 0.5));

  add(text(scene, 316, 6, '공포', 12, COLORS.dim));
  for (let i = 0; i < BALANCE.fear.max; i++) {
    const on = i < run.fear;
    add(scene.add.rectangle(316 + i * 13, 34, 11, 14, on ? (run.fear >= 7 ? 0xb03a5a : 0x7a4a9a) : 0x221e2b).setOrigin(0, 0.5));
  }

  const w = totalWeight(run);
  const wColor = w > maxDeployWeight(run.canopy) ? COLORS.bad : w > cn.optimal ? COLORS.gold : COLORS.good;
  add(text(scene, 460, 8, `공격 ${s.atk}  방어 ${s.def}  속도 ${s.speed}`, 14));
  add(text(scene, 460, 30, `재료 ${bagWeight(run.materials).toFixed(1)}kg${run.scrolls.length ? ` · 두루마리 ${run.scrolls.length}` : ''}`, 14, COLORS.gold));
  add(text(scene, 815, 30, `무게 ${w}/${cn.optimal}kg`, 14, wColor));
  add(text(scene, 680, 8, `낙하산(${cn.label})`, 14, COLORS.dim));
  add(text(scene, 815, 8, `회복약 ${run.consumables.potion} · 진정제 ${run.consumables.tonic}`, 12, COLORS.dim));
  add(text(scene, 680, 30, `${'■'.repeat(run.canopyDur)}${'□'.repeat(Math.max(0, cn.durability - run.canopyDur))}`, 14, run.canopyDur <= 1 ? COLORS.bad : COLORS.gold));

  add(scene.add.rectangle(0, H - 34, W, 34, 0x0d0c12).setOrigin(0));
  (['weapon', 'armor', 'charm1', 'charm2'] as EquipSlot[]).forEach((slot, i) => {
    const it = run.equipment[slot];
    add(text(scene, 14 + i * 236, H - 25, `${SLOT_LABEL[slot]}: ${it ? `${it.name}(${it.weight}kg)` : '없음'}`, 13, it ? COLORS.text : COLORS.dim));
  });
  c.setScrollFactor(0, 0, true);
  c.setDepth(100);
}
