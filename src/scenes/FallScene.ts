import Phaser from 'phaser';
import { BALANCE } from '../balance';
import { fallParams, rollHiddenEntrance, RunState, totalWeight } from '../logic/run';
import { makeRng, Rng } from '../logic/rng';
import { state } from '../state';
import { COLORS, H, text, W } from '../ui';

const WALL = 90; // 왼쪽 탑 벽 너비
const PLAYER_Y = 150;

interface Obstacle {
  rect: Phaser.GameObjects.Rectangle;
  vx: number;
}

/** 낙하 구간: 좌우로 피하며 내려간다. 무거울수록 빠르고 둔하다. */
export class FallScene extends Phaser.Scene {
  private run!: RunState;
  private rng!: Rng;
  private params!: ReturnType<typeof fallParams>;
  private weight = 0;

  private canopy!: Phaser.GameObjects.Rectangle;
  private body!: Phaser.GameObjects.Rectangle;
  private ground: Phaser.GameObjects.Rectangle | null = null;
  private obstacles: Obstacle[] = [];
  private keys!: Record<'left' | 'right' | 'a' | 'd', Phaser.Input.Keyboard.Key>;

  private x = W / 2;
  private vx = 0;
  private traveled = 0;
  private nextSpawnAt = 0;
  private durability = 0;
  private invuln = 0;
  private ended = false;
  /** 숨은 입구가 나타날 낙하 거리 (없으면 null) */
  private hiddenAt: number | null = null;
  private hiddenDoor: Phaser.GameObjects.Rectangle | null = null;

  private altFill!: Phaser.GameObjects.Rectangle;
  private durText!: Phaser.GameObjects.Text;

  constructor() {
    super('Fall');
  }

  create() {
    this.input.keyboard?.removeAllListeners();
    this.run = state.run!;
    this.rng = makeRng(this.run.seed ^ 0x5eed);
    this.weight = totalWeight(this.run);
    this.params = fallParams(this.run.floor, this.weight);
    this.obstacles = [];
    this.ground = null;
    this.x = W / 2;
    this.vx = 0;
    this.traveled = 0;
    this.nextSpawnAt = 200;
    this.durability = this.run.canopyMax;
    this.invuln = 0;
    this.ended = false;
    this.hiddenDoor = null;
    this.hiddenAt = null;

    const resume = state.fallResume;
    state.fallResume = null;
    if (resume) {
      // 히든 방에서 나와 같은 높이에서 이어서 떨어진다 (입구는 한 번만)
      this.traveled = resume.traveled;
      this.nextSpawnAt = resume.traveled + 250;
      this.durability = resume.durability;
      this.invuln = 1.2;
    } else {
      const at = rollHiddenEntrance(this.run.floor, this.rng);
      if (at !== null) this.hiddenAt = at * this.params.distance;
    }

    this.add.rectangle(0, 0, WALL, H, 0x2a2533).setOrigin(0);
    // 벽 무늬 (떨어지는 느낌을 주는 줄)
    for (let i = 0; i < 12; i++) {
      const line = this.add.rectangle(0, i * 50, WALL, 3, 0x3a3346).setOrigin(0);
      line.setData('wallLine', true);
      this.obstacles.push({ rect: line, vx: 0 });
    }

    this.canopy = this.add.rectangle(this.x, PLAYER_Y - 26, 70, 16, 0xe8e2d0).setStrokeStyle(2, 0x000000);
    this.body = this.add.rectangle(this.x, PLAYER_Y, 16, 22, COLORS.player);

    // 오른쪽 고도 막대
    this.add.rectangle(W - 30, 70, 14, H - 140, 0x000000).setOrigin(0.5, 0).setStrokeStyle(1, 0x555555);
    this.altFill = this.add.rectangle(W - 30, 70, 12, H - 140, 0x6fa8dc).setOrigin(0.5, 0);
    text(this, W - 30, 50, `${this.run.floor}층`, 13, COLORS.dim, 0.5);
    text(this, W - 30, H - 64, '땅', 13, COLORS.dim, 0.5);

    text(this, WALL + 16, 12, `무게 ${this.weight} · 낙하 속도 ${Math.round(this.params.fallSpeed)} · 조작 ${Math.round(this.params.steerFactor * 100)}%`, 15);
    this.durText = text(this, WALL + 16, 36, '', 15, COLORS.gold);
    text(this, WALL + 16, H - 28, '← → 또는 A D 로 피하기', 14, COLORS.dim);
    this.updateDurText();

    const kb = this.input.keyboard!;
    this.keys = {
      left: kb.addKey('LEFT'),
      right: kb.addKey('RIGHT'),
      a: kb.addKey('A'),
      d: kb.addKey('D'),
    };
  }

  private updateDurText() {
    this.durText.setText(`낙하산 ${'■'.repeat(this.durability)}${'□'.repeat(Math.max(0, this.run.canopyMax - this.durability))}`);
  }

  private spawnObstacle() {
    const r = this.rng();
    const y = H + 30;
    const playW = W - WALL - 60;
    if (r < 0.5) {
      // 튀어나온 구조물 (벽이나 공중의 들보)
      const w = 120 + this.rng() * Math.min(280, playW * 0.45);
      const fromWall = this.rng() < 0.5;
      const x = fromWall ? WALL : WALL + this.rng() * (playW - w);
      const rect = this.add.rectangle(x, y, w, 18, 0x6b6375).setOrigin(0, 0.5);
      this.obstacles.push({ rect, vx: 0 });
    } else if (r < 0.85) {
      // 새: 옆으로 움직인다
      const dir = this.rng() < 0.5 ? 1 : -1;
      const x = WALL + 40 + this.rng() * (playW - 80);
      const rect = this.add.rectangle(x, y, 34, 16, 0x222222).setStrokeStyle(2, 0xaa4444);
      this.obstacles.push({ rect, vx: dir * (70 + this.rng() * 110) });
    } else {
      // 화살: 빠르게 가로지른다
      const dir = this.rng() < 0.5 ? 1 : -1;
      const x = dir > 0 ? WALL : W - 60;
      const rect = this.add.rectangle(x, y + 120, 44, 5, 0xffd966);
      this.obstacles.push({ rect, vx: dir * 320 });
    }
  }

  update(_t: number, deltaMs: number) {
    if (this.ended) return;
    const dt = Math.min(0.05, deltaMs / 1000);
    const p = this.params;

    // 좌우 조작
    const left = this.keys.left.isDown || this.keys.a.isDown;
    const right = this.keys.right.isDown || this.keys.d.isDown;
    const input = (right ? 1 : 0) - (left ? 1 : 0);
    this.vx += input * p.steerAccel * dt;
    if (input === 0) this.vx *= Math.pow(0.02, dt); // 손을 떼면 서서히 멈춤
    this.vx = Phaser.Math.Clamp(this.vx, -p.steerMaxSpeed, p.steerMaxSpeed);
    this.x += this.vx * dt;
    const minX = WALL + 36;
    const maxX = W - 80;
    if (this.x < minX || this.x > maxX) {
      this.x = Phaser.Math.Clamp(this.x, minX, maxX);
      this.vx = 0;
    }
    this.canopy.x = this.x;
    this.body.x = this.x;
    // 흔들림 (무거울수록 크게)
    this.canopy.rotation = Phaser.Math.Clamp(-this.vx / 1200, -0.3, 0.3);

    // 떨어지기 = 세상이 위로 올라간다
    const dy = p.fallSpeed * dt;
    this.traveled += dy;
    for (const o of this.obstacles) {
      o.rect.y -= dy;
      o.rect.x += o.vx * dt;
      if (o.rect.getData('wallLine') && o.rect.y < -10) o.rect.y += 600;
    }
    this.obstacles = this.obstacles.filter((o) => {
      if (o.rect.y < -60 && !o.rect.getData('wallLine')) {
        o.rect.destroy();
        return false;
      }
      return true;
    });

    const remaining = p.distance - this.traveled;
    if (this.hiddenAt !== null && !this.hiddenDoor && this.traveled >= this.hiddenAt) {
      this.spawnHiddenDoor();
    }
    const nearHidden = this.hiddenAt !== null && Math.abs(this.traveled - this.hiddenAt) < 160;
    if (this.traveled >= this.nextSpawnAt && remaining > 300 && !nearHidden) {
      this.spawnObstacle();
      this.nextSpawnAt += p.obstacleGap * (0.6 + this.rng() * 0.8);
    }

    // 땅
    if (!this.ground && remaining < H - PLAYER_Y) {
      this.ground = this.add.rectangle(WALL, PLAYER_Y + remaining + 11, W - WALL, 200, 0x2f3b24).setOrigin(0, 0);
    }
    if (this.ground) this.ground.y -= dy;

    this.altFill.height = (H - 140) * Phaser.Math.Clamp(remaining / p.distance, 0, 1);

    // 충돌
    this.invuln = Math.max(0, this.invuln - dt);
    this.canopy.setAlpha(this.invuln > 0 && Math.floor(this.invuln * 10) % 2 === 0 ? 0.3 : 1);
    if (this.hiddenDoor) {
      this.hiddenDoor.y -= dy;
      if (Phaser.Geom.Rectangle.Overlaps(this.body.getBounds(), this.hiddenDoor.getBounds())) {
        this.enterHidden();
        return;
      }
      if (this.hiddenDoor.y < -80) {
        this.hiddenDoor.destroy();
        this.hiddenDoor = null;
        this.hiddenAt = null;
      }
    }

    if (this.invuln <= 0) {
      const a = this.canopy.getBounds();
      const b = this.body.getBounds();
      for (const o of this.obstacles) {
        if (o.rect.getData('wallLine')) continue;
        const ob = o.rect.getBounds();
        if (Phaser.Geom.Rectangle.Overlaps(a, ob) || Phaser.Geom.Rectangle.Overlaps(b, ob)) {
          this.onHit();
          break;
        }
      }
    }

    if (remaining <= 0) this.finish('escape');
  }

  private spawnHiddenDoor() {
    const h = BALANCE.fall.hidden;
    // 벽 속 갈라진 틈. 벽에 바짝 붙어야 닿는다
    this.hiddenDoor = this.add
      .rectangle(WALL - 30, H + 40, 30 + h.reach, h.height, 0x7a3fd0)
      .setOrigin(0, 0.5)
      .setStrokeStyle(2, 0xd6b8ff);
    this.tweens.add({ targets: this.hiddenDoor, alpha: 0.45, duration: 250, yoyo: true, repeat: -1 });
    const hint = text(this, WALL + 50, H - 60, '← 벽에 빛나는 틈이 있다!', 16, '#d6b8ff');
    this.tweens.add({ targets: hint, alpha: 0, delay: 1500, duration: 600, onComplete: () => hint.destroy() });
  }

  private enterHidden() {
    this.ended = true;
    state.fallResume = { traveled: this.traveled, durability: this.durability };
    this.cameras.main.flash(250, 200, 160, 255);
    this.time.delayedCall(300, () => this.scene.start('Climb', { hidden: true }));
  }

  private onHit() {
    this.durability -= 1;
    this.invuln = BALANCE.fall.invulnSeconds;
    this.cameras.main.shake(150, 0.01);
    this.updateDurText();
    if (this.durability <= 0) {
      this.canopy.setFillStyle(0x553333);
      this.finish('crash');
    }
  }

  private finish(outcome: 'escape' | 'crash') {
    this.ended = true;
    if (outcome === 'crash') {
      this.tweens.add({ targets: [this.canopy, this.body], y: H + 60, duration: 700, ease: 'Quad.easeIn' });
    }
    this.time.delayedCall(outcome === 'crash' ? 900 : 400, () => this.scene.start('Result', { outcome }));
  }
}
