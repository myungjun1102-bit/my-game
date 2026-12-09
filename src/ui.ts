import Phaser from 'phaser';

export const W = 960;
export const H = 540;
export const FONT = '"Noto Sans KR", "Malgun Gothic", "Apple SD Gothic Neo", "WenQuanYi Zen Hei", sans-serif';

export const COLORS = {
  bg: 0x14121a,
  panel: 0x221e2b,
  panelLine: 0x4a4258,
  text: '#e8e2d0',
  dim: '#8f8799',
  good: '#7fd18b',
  bad: '#e0736a',
  gold: '#f0c75e',
  player: 0x6fa8dc,
  enemy: 0xc0504d,
};

export function text(
  scene: Phaser.Scene,
  x: number,
  y: number,
  str: string,
  size = 18,
  color: string = COLORS.text,
  origin = 0,
): Phaser.GameObjects.Text {
  return scene.add
    .text(x, y, str, { fontFamily: FONT, fontSize: `${size}px`, color, lineSpacing: 4 })
    .setOrigin(origin, origin === 0.5 ? 0.5 : 0);
}

const KEY_LABEL: Record<string, string> = { ONE: '1', TWO: '2', THREE: '3', FOUR: '4', FIVE: '5', SIX: '6', SPACE: 'Space', ESC: 'Esc', LEFT: '←', RIGHT: '→' };

export const NUM_KEYS = ['ONE', 'TWO', 'THREE', 'FOUR', 'FIVE', 'SIX'];

/** 클릭 + 단축키 둘 다 되는 버튼 */
export function button(
  scene: Phaser.Scene,
  x: number,
  y: number,
  w: number,
  h: number,
  label: string,
  onClick: () => void,
  opts: { key?: string; color?: number; enabled?: boolean; size?: number; selected?: boolean } = {},
): Phaser.GameObjects.Container {
  const enabled = opts.enabled ?? true;
  const bg = scene.add
    .rectangle(0, 0, w, h, opts.color ?? COLORS.panel)
    .setStrokeStyle(opts.selected ? 4 : 2, opts.selected ? 0xffd966 : enabled ? 0xbfb59a : COLORS.panelLine)
    .setAlpha(enabled ? 1 : 0.45);
  const keyHint = opts.key ? `[${KEY_LABEL[opts.key] ?? opts.key}] ` : '';
  const t = text(scene, 0, 0, keyHint + label, opts.size ?? 18, enabled ? COLORS.text : COLORS.dim, 0.5).setAlign(
    'center',
  );
  const c = scene.add.container(x, y, [bg, t]);
  if (enabled) {
    bg.setInteractive({ useHandCursor: true })
      .on('pointerover', () => bg.setFillStyle(0x3a3346))
      .on('pointerout', () => bg.setFillStyle(opts.color ?? COLORS.panel))
      .on('pointerdown', onClick);
    if (opts.key) {
      const handler = () => {
        if (c.active) onClick();
      };
      scene.input.keyboard?.on(`keydown-${opts.key}`, handler);
      c.once('destroy', () => scene.input.keyboard?.off(`keydown-${opts.key}`, handler));
    }
  }
  return c;
}

/** HP 같은 막대 */
export class Bar {
  private bg: Phaser.GameObjects.Rectangle;
  private fg: Phaser.GameObjects.Rectangle;
  private label: Phaser.GameObjects.Text;
  constructor(
    scene: Phaser.Scene,
    private x: number,
    y: number,
    private w: number,
    h: number,
    color: number,
  ) {
    this.bg = scene.add.rectangle(x, y, w, h, 0x000000).setOrigin(0, 0.5).setStrokeStyle(1, 0x555555);
    this.fg = scene.add.rectangle(x, y, w, h - 2, color).setOrigin(0, 0.5);
    this.label = text(scene, x + w / 2, y, '', 13, '#ffffff', 0.5);
  }
  set(value: number, max: number) {
    const r = Phaser.Math.Clamp(value / Math.max(1, max), 0, 1);
    this.fg.width = this.w * r;
    this.label.setText(`${Math.ceil(value)} / ${max}`);
  }
  destroy() {
    this.bg.destroy();
    this.fg.destroy();
    this.label.destroy();
  }
  get left() {
    return this.x;
  }
}

/** 떠오르며 사라지는 글자 (데미지 숫자 등) */
export function floatText(scene: Phaser.Scene, x: number, y: number, str: string, color: string, size = 22) {
  const t = text(scene, x, y, str, size, color, 0.5).setStroke('#000', 4);
  scene.tweens.add({ targets: t, y: y - 40, alpha: 0, duration: 800, onComplete: () => t.destroy() });
}
