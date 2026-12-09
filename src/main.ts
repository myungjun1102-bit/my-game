import Phaser from 'phaser';
import { W, H, COLORS } from './ui';
import { TownScene } from './scenes/TownScene';
import { ClimbScene } from './scenes/ClimbScene';
import { FallScene } from './scenes/FallScene';
import { ResultScene } from './scenes/ResultScene';
import { state } from './state';

const game = new Phaser.Game({
  type: Phaser.AUTO,
  parent: 'game',
  width: W,
  height: H,
  backgroundColor: COLORS.bg,
  scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  // 첫 씬이 맨 앞
  scene: [TownScene, ClimbScene, FallScene, ResultScene],
});

// 개발 중에만: 브라우저 콘솔에서 window.__lc.state 로 상태를 들여다볼 수 있다
if (import.meta.env.DEV) {
  (window as unknown as { __lc: unknown }).__lc = { game, state };
}
