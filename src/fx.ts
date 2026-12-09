import Phaser from 'phaser';
import { visionRadius } from './logic/floor';

/** 공포 시야: 가운데만 보이고 바깥은 어둡다. 공포 단계별 텍스처를 만들어 재사용 */
export function fearDarkness(scene: Phaser.Scene, fear: number): string {
  const key = `dark-${fear}`;
  if (scene.textures.exists(key)) return key;
  const size = 2200;
  const tex = scene.textures.createCanvas(key, size, size)!;
  const ctx = tex.getContext();
  const rad = visionRadius(fear);
  const g = ctx.createRadialGradient(size / 2, size / 2, rad * 0.55, size / 2, size / 2, rad);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(5,4,8,0.97)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  tex.refresh();
  return key;
}
