import Phaser from 'phaser';
import { BALANCE } from '../balance';
import { canopyInfo, fallParams, rollHiddenEntrance, RunState, totalWeight } from '../logic/run';
import { makeRng, Rng } from '../logic/rng';
import { gustAccel, rollWeather, WEATHERS, WeatherKind, weatherIntensity } from '../logic/weather';
import { state } from '../state';
import { COLORS, H, text, W } from '../ui';

const WALL = 90; // 왼쪽 탑 벽 너비
const PLAYER_Y = 150;
const MIN_X = WALL + 36;
const MAX_X = W - 80;

/** 위나 아래에서 다가오는 날씨 물체 (우박, 눈덩이) */
interface Flake {
  rect: Phaser.GameObjects.Rectangle;
  vx: number;
  /** 화면 기준 세로 속도 (+ 아래로) */
  vy: number;
}

/**
 * 낙하 구간: 좌우로 날씨를 피하며 내려간다.
 * 방해 요소는 날씨 하나뿐 (비바람·번개·우박·눈보라 중 하나).
 * 무거울수록 빠르고 조작이 둔하다.
 */
export class FallScene extends Phaser.Scene {
  private run!: RunState;
  private rng!: Rng;
  private params!: ReturnType<typeof fallParams>;
  private weight = 0;
  private weather: WeatherKind = 'wind';
  private intensity = 1;

  private canopy!: Phaser.GameObjects.Rectangle;
  private body!: Phaser.GameObjects.Rectangle;
  private ground: Phaser.GameObjects.Rectangle | null = null;
  private wallLines: Phaser.GameObjects.Rectangle[] = [];
  private flakes: Flake[] = [];
  private fx!: Phaser.GameObjects.Container;
  private keys!: Record<'left' | 'right' | 'a' | 'd', Phaser.Input.Keyboard.Key>;

  private x = W / 2;
  private vx = 0;
  private traveled = 0;
  private durability = 0;
  private invuln = 0;
  private ended = false;
  private hiddenAt: number | null = null;
  private hiddenDoor: Phaser.GameObjects.Rectangle | null = null;

  // 날씨 타이머
  private nextEventIn = 0;
  private spawnAcc = 0;
  private gust: { dir: number; warn: number; left: number; sign?: Phaser.GameObjects.Text } | null = null;
  private bolt: { x: number; warn: number; col: Phaser.GameObjects.Rectangle } | null = null;

  /** 공포로 인한 조작 흔들림 */
  private wobbleAcc = 0;
  private wobbleTimer = 0;

  private altFill!: Phaser.GameObjects.Rectangle;
  private durText!: Phaser.GameObjects.Text;

  constructor() {
    super('Fall');
  }

  create() {
    this.input.keyboard?.removeAllListeners();
    this.run = state.run!;
    this.rng = makeRng(this.run.seed ^ 0x5eed ^ (this.run.floor * 31));
    this.weight = totalWeight(this.run);
    this.params = fallParams(this.run.floor, this.weight, this.run.canopy, this.run.fear);
    this.wobbleAcc = 0;
    this.wobbleTimer = 0;
    this.weather = this.run.weather ?? rollWeather(this.rng);
    this.run.weather = this.weather;
    this.intensity = weatherIntensity(this.run.floor);

    this.flakes = [];
    this.wallLines = [];
    this.ground = null;
    this.hiddenDoor = null;
    this.hiddenAt = null;
    this.gust = null;
    this.bolt = null;
    this.x = W / 2;
    this.vx = 0;
    this.traveled = 0;
    this.durability = this.run.canopyDur;
    this.invuln = 0;
    this.ended = false;
    this.nextEventIn = 1.5;
    this.spawnAcc = 0;

    const resume = state.fallResume;
    state.fallResume = null;
    if (resume) {
      // 히든 방에서 나와 같은 높이에서 이어서 떨어진다 (입구는 한 번만)
      this.traveled = resume.traveled;
      this.durability = resume.durability;
      this.invuln = 1.2;
    } else {
      const at = rollHiddenEntrance(this.run.floor, this.rng);
      if (at !== null) this.hiddenAt = at * this.params.distance;
    }

    this.add.rectangle(0, 0, WALL, H, 0x2a2533).setOrigin(0);
    for (let i = 0; i < 12; i++) this.wallLines.push(this.add.rectangle(0, i * 50, WALL, 3, 0x3a3346).setOrigin(0));
    this.fx = this.add.container();

    this.canopy = this.add.rectangle(this.x, PLAYER_Y - 26, 70, 16, 0xe8e2d0).setStrokeStyle(2, 0x000000).setDepth(10);
    this.body = this.add.rectangle(this.x, PLAYER_Y, 16, 22, COLORS.player).setDepth(10);

    if (this.weather === 'blizzard') {
      // 시야 가리기: 아래쪽이 하얗게 덮인다
      const from = BALANCE.weather.blizzard.visibleUntil;
      const g = this.add.graphics().setDepth(5);
      for (let i = 0; i < 8; i++) {
        g.fillStyle(0xe8eef8, 0.12 + i * 0.1);
        g.fillRect(WALL, from + i * 14, W - WALL, 14);
      }
      g.fillStyle(0xe8eef8, 0.95);
      g.fillRect(WALL, from + 8 * 14, W - WALL, H);
    }

    const hudStart = this.children.list.length;
    // 오른쪽 고도 막대
    this.add.rectangle(W - 30, 70, 14, H - 140, 0x000000).setOrigin(0.5, 0).setStrokeStyle(1, 0x555555);
    this.altFill = this.add.rectangle(W - 30, 70, 12, H - 140, 0x6fa8dc).setOrigin(0.5, 0);
    text(this, W - 30, 50, `${this.run.floor}층`, 13, COLORS.dim, 0.5);
    text(this, W - 30, H - 64, '땅', 13, COLORS.dim, 0.5);

    const info = WEATHERS[this.weather];
    const p0 = this.params;
    text(this, WALL + 16, 12, `무게 ${this.weight}kg / 적정 ${canopyInfo(this.run.canopy).optimal}kg · 낙하 속도 ${Math.round(this.params.fallSpeed)} · 조작 ${Math.round(this.params.steerFactor * 100)}%`, 15).setStroke('#000', 3);
    this.durText = text(this, WALL + 16, 36, '', 15, COLORS.gold).setStroke('#000', 3);
    text(this, WALL + 16, 60, `날씨: ${info.label}${p0.wobble > 0 ? ' · 공포로 손이 떨린다' : ''}`, 15, info.color).setStroke('#000', 3);
    text(this, WALL + 16, H - 28, '← → 또는 A D 로 피하기', 14, COLORS.dim).setStroke('#000', 3);
    this.updateDurText();
    for (const o of this.children.list.slice(hudStart)) (o as unknown as Phaser.GameObjects.Components.Depth).setDepth(20);

    if (!resume) {
      const banner = text(this, (W + WALL) / 2, 250, `${info.label}\n${info.hint}`, 22, info.color, 0.5)
        .setAlign('center')
        .setStroke('#000', 5)
        .setDepth(20);
      this.tweens.add({ targets: banner, alpha: 0, delay: 1400, duration: 500, onComplete: () => banner.destroy() });
    }

    const kb = this.input.keyboard!;
    this.keys = { left: kb.addKey('LEFT'), right: kb.addKey('RIGHT'), a: kb.addKey('A'), d: kb.addKey('D') };
  }

  private updateDurText() {
    this.durText.setText(`낙하산 ${'■'.repeat(Math.max(0, this.durability))}${'□'.repeat(Math.max(0, canopyInfo(this.run.canopy).durability - this.durability))}`);
  }

  private rand(min: number, max: number) {
    return min + this.rng() * (max - min);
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
    if (p.wobble > 0) {
      this.wobbleTimer -= dt;
      if (this.wobbleTimer <= 0) {
        this.wobbleTimer = 0.4 + this.rng() * 0.4;
        this.wobbleAcc = (this.rng() * 2 - 1) * p.wobble * 3;
      }
      this.vx += this.wobbleAcc * dt;
    }
    if (input === 0 && !this.gust?.left) this.vx *= Math.pow(0.02, dt); // 손을 떼면 서서히 멈춤
    if (this.gust && this.gust.warn <= 0 && this.gust.left > 0) {
      this.vx += this.gust.dir * gustAccel(this.run.floor, this.weight) * dt;
    }
    const cap = this.weather === 'wind' ? p.steerMaxSpeed * 1.6 : p.steerMaxSpeed;
    this.vx = Phaser.Math.Clamp(this.vx, -cap, cap);
    this.x += this.vx * dt;
    if (this.x < MIN_X || this.x > MAX_X) {
      const impact = Math.abs(this.vx);
      this.x = Phaser.Math.Clamp(this.x, MIN_X, MAX_X);
      this.vx = 0;
      if (this.weather === 'wind' && impact >= BALANCE.weather.wind.wallHitSpeed && this.invuln <= 0) this.onHit();
    }
    this.canopy.x = this.x;
    this.body.x = this.x;
    this.canopy.rotation = Phaser.Math.Clamp(-this.vx / 1200, -0.3, 0.3);

    // 떨어지기 = 세상이 위로 올라간다
    const dy = p.fallSpeed * dt;
    this.traveled += dy;
    for (const l of this.wallLines) {
      l.y -= dy;
      if (l.y < -10) l.y += 600;
    }
    const remaining = p.distance - this.traveled;

    if (remaining > 250) this.updateWeather(dt, dy);
    this.moveFlakes(dt, dy);

    // 숨은 입구
    if (this.hiddenAt !== null && !this.hiddenDoor && this.traveled >= this.hiddenAt) this.spawnHiddenDoor();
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

    // 땅
    if (!this.ground && remaining < H - PLAYER_Y) {
      this.ground = this.add.rectangle(WALL, PLAYER_Y + remaining + 11, W - WALL, 200, 0x2f3b24).setOrigin(0, 0);
    }
    if (this.ground) this.ground.y -= dy;
    this.altFill.height = (H - 140) * Phaser.Math.Clamp(remaining / p.distance, 0, 1);

    // 충돌 (우박·눈덩이)
    this.invuln = Math.max(0, this.invuln - dt);
    this.canopy.setAlpha(this.invuln > 0 && Math.floor(this.invuln * 10) % 2 === 0 ? 0.3 : 1);
    if (this.invuln <= 0) {
      const a = this.canopy.getBounds();
      const b = this.body.getBounds();
      for (const f of this.flakes) {
        const ob = f.rect.getBounds();
        if (Phaser.Geom.Rectangle.Overlaps(a, ob) || Phaser.Geom.Rectangle.Overlaps(b, ob)) {
          f.rect.destroy();
          this.flakes = this.flakes.filter((x) => x !== f);
          this.onHit();
          break;
        }
      }
    }

    if (remaining <= 0 && !this.ended) this.finish('escape');
  }

  // ---------- 날씨 ----------

  private updateWeather(dt: number, _dy: number) {
    const k = this.intensity;
    switch (this.weather) {
      case 'wind': {
        const c = BALANCE.weather.wind;
        // 빗줄기 (분위기)
        if (this.rng() < dt * 40) this.spawnFlakeFx(0x8fc3e8);
        if (this.gust) {
          if (this.gust.warn > 0) {
            this.gust.warn -= dt;
          } else {
            this.gust.left -= dt;
            if (this.gust.left <= 0) {
              this.gust.sign?.destroy();
              this.gust = null;
            }
          }
        } else {
          this.nextEventIn -= dt;
          if (this.nextEventIn <= 0) {
            const dir = this.rng() < 0.5 ? -1 : 1;
            const sign = text(this, (W + WALL) / 2, 110, dir > 0 ? '돌풍 →→→' : '←←← 돌풍', 26, '#8fc3e8', 0.5).setStroke('#000', 5).setDepth(20);
            this.tweens.add({ targets: sign, alpha: 0.3, duration: 150, yoyo: true, repeat: -1 });
            this.gust = { dir, warn: c.warnSeconds, left: c.gustSeconds * Math.min(1.8, k), sign };
            this.nextEventIn = this.rand(c.gapMin, c.gapMax) / Math.sqrt(k);
          }
        }
        break;
      }
      case 'lightning': {
        const c = BALANCE.weather.lightning;
        if (this.bolt) {
          this.bolt.warn -= dt;
          if (this.bolt.warn <= 0) {
            const col = this.bolt.col;
            col.setFillStyle(0xffffaa, 0.95);
            this.cameras.main.flash(80, 255, 255, 200);
            if (Math.abs(this.x - this.bolt.x) < c.columnWidth / 2 + 10 && this.invuln <= 0) this.onHit();
            this.time.delayedCall(120, () => col.destroy());
            this.bolt = null;
          }
        } else {
          this.nextEventIn -= dt;
          if (this.nextEventIn <= 0) {
            // 플레이어 근처를 노린다
            const bx = Phaser.Math.Clamp(this.x + this.rand(-120, 120), MIN_X, MAX_X);
            const col = this.add.rectangle(bx, H / 2, c.columnWidth, H, 0xffe066, 0.18);
            this.tweens.add({ targets: col, alpha: 0.5, duration: 120, yoyo: true, repeat: -1 });
            this.bolt = { x: bx, warn: c.warnSeconds, col };
            this.nextEventIn = this.rand(c.gapMin, c.gapMax) / Math.sqrt(k);
          }
        }
        break;
      }
      case 'hail': {
        const c = BALANCE.weather.hail;
        this.spawnAcc += dt * c.perSecond * k;
        while (this.spawnAcc >= 1) {
          this.spawnAcc -= 1;
          const rect = this.add.rectangle(this.rand(MIN_X - 20, MAX_X + 20), -10, c.size, c.size, 0xd0d8e0).setStrokeStyle(1, 0x6a7380);
          this.flakes.push({ rect, vx: this.rand(-20, 20), vy: this.rand(c.speedMin, c.speedMax) });
        }
        break;
      }
      case 'blizzard': {
        const c = BALANCE.weather.blizzard;
        if (this.rng() < dt * 30) this.spawnFlakeFx(0xffffff);
        this.spawnAcc += dt * c.perSecond * k;
        while (this.spawnAcc >= 1) {
          this.spawnAcc -= 1;
          const s = this.rand(26, 44);
          const rect = this.add.rectangle(this.rand(MIN_X, MAX_X), H + 30, s, s * 0.8, 0xffffff).setStrokeStyle(2, 0x9fb3c8);
          // 눈덩이는 거의 떠 있고 내가 그쪽으로 떨어진다 → 화면에선 위로 올라온다
          this.flakes.push({ rect, vx: this.rand(-c.drift, c.drift), vy: -this.params.fallSpeed * 0.9 });
        }
        break;
      }
    }
  }

  /** 닿아도 괜찮은 장식용 빗줄기/눈송이 */
  private spawnFlakeFx(color: number) {
    const r = this.add.rectangle(this.rand(WALL, W - 50), -10, 2, this.weather === 'wind' ? 14 : 3, color, 0.6);
    this.fx.add(r);
    const windX = this.gust && this.gust.warn <= 0 ? this.gust.dir * 200 : 0;
    this.tweens.add({ targets: r, y: H + 20, x: r.x + windX, duration: 600, onComplete: () => r.destroy() });
  }

  private moveFlakes(dt: number, _dy: number) {
    for (const f of this.flakes) {
      f.rect.x = Phaser.Math.Clamp(f.rect.x + f.vx * dt, WALL + 10, W - 60);
      f.rect.y += f.vy * dt;
    }
    this.flakes = this.flakes.filter((f) => {
      if (f.rect.y > H + 60 || f.rect.y < -60) {
        f.rect.destroy();
        return false;
      }
      return true;
    });
  }

  // ---------- 히든 방 ----------

  private spawnHiddenDoor() {
    const h = BALANCE.fall.hidden;
    // 벽 속 갈라진 틈. 벽에 바짝 붙어야 닿는다
    this.hiddenDoor = this.add
      .rectangle(WALL - 30, H + 40, 30 + h.reach, h.height, 0x7a3fd0)
      .setOrigin(0, 0.5)
      .setStrokeStyle(2, 0xd6b8ff);
    this.tweens.add({ targets: this.hiddenDoor, alpha: 0.45, duration: 250, yoyo: true, repeat: -1 });
    const hint = text(this, WALL + 50, H - 60, '← 벽에 빛나는 틈이 있다!', 16, '#d6b8ff').setStroke('#000', 3).setDepth(20);
    this.tweens.add({ targets: hint, alpha: 0, delay: 1500, duration: 600, onComplete: () => hint.destroy() });
  }

  private enterHidden() {
    this.ended = true;
    state.fallResume = { traveled: this.traveled, durability: this.durability };
    this.cameras.main.flash(250, 200, 160, 255);
    this.time.delayedCall(300, () => this.scene.start('Room', { mode: 'hidden' }));
  }

  // ---------- 피해 / 끝 ----------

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
    if (this.ended) return;
    this.ended = true;
    this.run.weather = null;
    this.run.canopyDur = Math.max(0, this.durability);
    if (outcome === 'crash') {
      this.tweens.add({ targets: [this.canopy, this.body], y: H + 60, duration: 700, ease: 'Quad.easeIn' });
    }
    this.time.delayedCall(outcome === 'crash' ? 900 : 400, () => this.scene.start('Result', { outcome }));
  }
}
