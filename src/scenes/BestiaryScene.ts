import Phaser from 'phaser';
import { REACTION_LABEL } from '../logic/combat';
import { allMonsters } from '../logic/monsters';
import { state } from '../state';
import { button, COLORS, text, W } from '../ui';

/** 도감: 직접 때려 본 부위만 기록된다. 3번 쓰러뜨리면 행동 패턴과 설정 글이 열린다. */
export class BestiaryScene extends Phaser.Scene {
  private page = 0;

  constructor() {
    super('Bestiary');
  }

  create() {
    this.input.keyboard?.removeAllListeners();
    const list = allMonsters();
    this.page = Math.max(0, Math.min(this.page, list.length - 1));
    const m = list[this.page];
    const entry = state.meta.bestiary[m.id];
    const seen = !!entry && (entry.kills > 0 || Object.keys(entry.parts).length > 0);

    text(this, W / 2, 40, `도감 (${this.page + 1} / ${list.length})`, 22, COLORS.gold, 0.5);
    this.add.rectangle(200, 250, 160, 200, seen ? m.color : 0x15131a).setStrokeStyle(2, 0x555555);
    text(this, 200, 250, seen ? '' : '?', 60, COLORS.dim, 0.5);
    text(this, 200, 375, seen ? m.name : '???', 20, COLORS.text, 0.5);
    text(this, 200, 405, `쓰러뜨린 수 ${entry?.kills ?? 0}`, 14, COLORS.dim, 0.5);

    text(this, 340, 110, '부위', 18, COLORS.text);
    m.parts.forEach((p, i) => {
      const rx = entry?.parts[p.id];
      const name = seen ? p.name : '?';
      const color = rx === 'weak' ? '#ff9f43' : rx === 'hard' ? '#8fa3b8' : rx ? COLORS.text : COLORS.dim;
      text(this, 340, 145 + i * 30, `${name}  —  ${rx ? REACTION_LABEL[rx] : '?'}`, 16, color);
    });

    const unlocked = (entry?.kills ?? 0) >= 3;
    text(this, 340, 290, unlocked ? '행동 패턴' : '행동 패턴 (3번 쓰러뜨리면 열림)', 16, unlocked ? COLORS.text : COLORS.dim);
    text(this, 340, 316, unlocked ? m.pattern : '?', 15, COLORS.dim).setWordWrapWidth(560);
    text(this, 340, 370, unlocked ? '기록' : '기록 (3번 쓰러뜨리면 열림)', 16, unlocked ? COLORS.text : COLORS.dim);
    text(this, 340, 396, unlocked ? m.lore : '?', 15, COLORS.dim).setWordWrapWidth(560);

    button(this, 120, 490, 150, 44, '이전', () => this.flip(-1), { key: 'LEFT', size: 15, enabled: this.page > 0 });
    button(this, W / 2, 490, 200, 44, '마을로', () => this.scene.start('Town'), { key: 'ESC', size: 15 });
    button(this, W - 120, 490, 150, 44, '다음', () => this.flip(1), { key: 'RIGHT', size: 15, enabled: this.page < list.length - 1 });
  }

  private flip(d: number) {
    this.page += d;
    this.scene.restart();
  }
}
