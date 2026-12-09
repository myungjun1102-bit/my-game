import Phaser from 'phaser';
import { BALANCE } from '../balance';
import { applyWatchtower, EXIT_LABEL, FloorMap, generateFloor, shownDoorKind, visionRadius } from '../logic/floor';
import { ROOMS } from '../logic/rooms';
import { addFear, RunState } from '../logic/run';
import { drawRunHud } from '../hud';
import { state } from '../state';
import { COLORS, floatText, H, text, W } from '../ui';

const FLOOR_Y = 440;
const CEIL_Y = 76;
const PLAYER_H = 46;
const REACH = 46; // 이 거리 안이면 상호작용

type Target =
  | { kind: 'door'; index: number }
  | { kind: 'exit'; index: number }
  | { kind: 'fake'; index: number }
  | { kind: 'stairs' };

/**
 * 층 탐색: 옆에서 본 단면을 좌우로 걷는다. (A/D 또는 ←→, W/↑/Space로 상호작용)
 * 문 = 방, 오른쪽 끝 계단 = 다음 층, 숨은 탈출구는 가까이 가야 보인다.
 * 공포가 높을수록 시야가 좁아지고, 가짜 창문이 생기고, 문 표지가 뒤섞인다.
 */
export class FloorScene extends Phaser.Scene {
  private run!: RunState;
  private map!: FloorMap;
  private player!: Phaser.GameObjects.Rectangle;
  private keys!: Record<string, Phaser.Input.Keyboard.Key>;
  private world!: Phaser.GameObjects.Container;
  private hud!: Phaser.GameObjects.Container;
  private prompt!: Phaser.GameObjects.Text;
  private dark!: Phaser.GameObjects.Image;
  private darkFear = -1;
  private target: Target | null = null;
  private locked = false;

  constructor() {
    super('Floor');
  }

  create() {
    this.input.keyboard?.removeAllListeners();
    this.run = state.run!;
    this.locked = false;
    this.darkFear = -1;
    const r = this.run;
    let fresh = false;
    if (!r.map || r.map.floor !== r.floor) {
      r.map = generateFloor(r.seed, r.floor, r.floorsSinceExit);
      applyWatchtower(r.map, state.meta.buildings.watchtower);
      r.playerX = 120;
      fresh = true;
    }
    this.map = r.map;
    state.meta.bestFloor = Math.max(state.meta.bestFloor, r.floor);

    this.cameras.main.setBounds(0, 0, this.map.width, H);
    this.world = this.add.container();
    this.drawWorld();

    this.player = this.add.rectangle(r.playerX, FLOOR_Y - PLAYER_H / 2, 26, PLAYER_H, COLORS.player).setStrokeStyle(2, 0xffffff).setDepth(10);
    this.cameras.main.startFollow(this.player, true, 0.15, 0.15);
    this.prompt = text(this, 0, 0, '', 15, '#fff', 0.5).setStroke('#000', 4).setDepth(60);

    this.dark = this.add.image(0, 0, this.darkTexture(r.fear)).setDepth(50);
    this.hud = this.add.container();
    drawRunHud(this, this.hud, r);
    text(this, W / 2, H - 52, 'A D / ← → 이동 · W / ↑ / Space 조사하기', 13, COLORS.dim, 0.5).setScrollFactor(0).setDepth(101).setStroke('#000', 3);

    if (fresh) {
      const msg = this.map.bossFloor ? `${r.floor}층 — 무언가 거대한 것이 있다` : `${r.floor}층`;
      const t = text(this, W / 2, 140, msg, 30, COLORS.gold, 0.5).setScrollFactor(0).setDepth(102).setStroke('#000', 5);
      this.tweens.add({ targets: t, alpha: 0, delay: 900, duration: 500, onComplete: () => t.destroy() });
    }

    const kb = this.input.keyboard!;
    this.keys = {
      left: kb.addKey('LEFT'),
      right: kb.addKey('RIGHT'),
      a: kb.addKey('A'),
      d: kb.addKey('D'),
    };
    for (const k of ['W', 'UP', 'SPACE', 'E']) kb.on(`keydown-${k}`, () => this.interact());
  }

  /** 시야(공포) 텍스처: 가운데만 보이고 바깥은 어둡다 */
  private darkTexture(fear: number): string {
    const key = `dark-${fear}`;
    if (this.textures.exists(key)) return key;
    const size = 2200;
    const tex = this.textures.createCanvas(key, size, size)!;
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

  private drawWorld() {
    const m = this.map;
    const add = <T extends Phaser.GameObjects.GameObject>(o: T) => (this.world.add(o), o);
    // 벽과 바닥
    add(this.add.rectangle(0, CEIL_Y, m.width, FLOOR_Y - CEIL_Y, 0x1c1924).setOrigin(0));
    for (let x = 0; x < m.width; x += 64) {
      for (let y = CEIL_Y + 10; y < FLOOR_Y - 10; y += 40) {
        add(this.add.rectangle(x + ((y / 40) % 2) * 32, y, 60, 36, 0x221e2b).setOrigin(0));
      }
    }
    add(this.add.rectangle(0, FLOOR_Y, m.width, 30, 0x3a3346).setOrigin(0));
    add(this.add.rectangle(0, CEIL_Y - 10, m.width, 10, 0x3a3346).setOrigin(0));
    // 왼쪽 끝: 올라온 계단
    add(this.add.rectangle(20, FLOOR_Y - 60, 50, 60, 0x2a2533).setOrigin(0));
    add(text(this, 45, FLOOR_Y - 80, '아래층', 12, COLORS.dim, 0.5));

    // 계단 (오른쪽 끝)
    for (let i = 0; i < 6; i++) {
      add(this.add.rectangle(m.stairsX - 50 + i * 18, FLOOR_Y - i * 22, 22, 22 + i * 22, 0x4a4258).setOrigin(0, 1));
    }
    const locked = m.bossFloor && !m.bossDefeated;
    add(text(this, m.stairsX, FLOOR_Y - 170, locked ? '계단 (잠김)' : '계단 ↑', 15, locked ? COLORS.bad : COLORS.text, 0.5));
    if (this.run.floor >= BALANCE.floors) {
      add(text(this, m.stairsX, FLOOR_Y - 190, '옥상', 13, COLORS.dim, 0.5));
    }

    // 문
    m.doors.forEach((d, i) => {
      const shown = shownDoorKind(m, i, this.run.fear);
      const info = shown === '?' ? null : ROOMS[shown];
      const big = d.kind === 'boss';
      const dw = big ? 90 : 60;
      const dh = big ? 140 : 100;
      add(this.add.rectangle(d.x, FLOOR_Y - dh / 2, dw, dh, d.used ? 0x15131a : 0x3b2a1e).setStrokeStyle(3, d.used ? 0x2a2533 : 0x6b5236));
      add(this.add.rectangle(d.x, FLOOR_Y - dh - 22, 80, 24, d.used ? 0x15131a : info?.color ?? 0x333333).setStrokeStyle(1, 0x000000));
      add(text(this, d.x, FLOOR_Y - dh - 22, d.used ? '지나감' : info?.label ?? '?', 13, d.used ? COLORS.dim : '#fff', 0.5));
    });

    // 탈출구 (드러난 것만)
    m.exits.forEach((e) => {
      if (e.revealed) this.drawExit(add, e.x, EXIT_LABEL[e.type], false);
    });
    m.fakes.forEach((f) => {
      if (f.opened) {
        add(this.add.rectangle(f.x, 230, 64, 80, 0x2a2533).setStrokeStyle(2, 0x3a3346));
        add(text(this, f.x, 286, '벽', 12, COLORS.dim, 0.5));
      } else if (f.marked && this.run.fear >= f.fearAt) {
        this.drawExit(add, f.x, '가짜 창문', true);
      } else if (f.seen && this.run.fear >= f.fearAt) {
        this.drawExit(add, f.x, '창문', false);
      }
    });
  }

  private drawExit(add: <T extends Phaser.GameObjects.GameObject>(o: T) => T, x: number, label: string, fakeMarked: boolean) {
    add(this.add.rectangle(x, 230, 64, 80, 0x6a8fb8).setStrokeStyle(4, 0x8a7a5a));
    add(this.add.rectangle(x, 230, 4, 80, 0x8a7a5a));
    add(this.add.rectangle(x, 230, 64, 4, 0x8a7a5a));
    add(text(this, x, 286, label, 13, fakeMarked ? COLORS.bad : '#cfe6ff', 0.5));
  }

  update(_t: number, deltaMs: number) {
    if (this.locked) return;
    const dt = Math.min(0.05, deltaMs / 1000);
    const r = this.run;
    const m = this.map;
    const left = this.keys.left.isDown || this.keys.a.isDown;
    const right = this.keys.right.isDown || this.keys.d.isDown;
    const dir = (right ? 1 : 0) - (left ? 1 : 0);
    r.playerX = Phaser.Math.Clamp(r.playerX + dir * BALANCE.floor.walkSpeed * dt, 40, m.width - 40);
    this.player.x = r.playerX;
    this.dark.setPosition(r.playerX, FLOOR_Y - 120);
    if (this.darkFear !== r.fear) {
      this.darkFear = r.fear;
      this.dark.setTexture(this.darkTexture(r.fear));
    }

    // 가까이 가면 숨은 탈출구가 보인다 (가짜 창문도 진짜처럼 보인다)
    const reveal = BALANCE.floor.exitRevealDistance;
    m.exits.forEach((e) => {
      if (!e.revealed && Math.abs(e.x - r.playerX) < reveal) {
        e.revealed = true;
        this.drawExit((o) => (this.world.add(o), o), e.x, EXIT_LABEL[e.type], false);
        floatText(this, e.x, 190, `${EXIT_LABEL[e.type]}을 찾았다!`, '#cfe6ff', 18);
      }
    });
    m.fakes.forEach((f) => {
      const active = r.fear >= f.fearAt && !f.opened;
      if (active && !f.marked && !f.seen && Math.abs(f.x - r.playerX) < reveal) {
        f.seen = true;
        this.drawExit((o) => (this.world.add(o), o), f.x, '창문', false);
        floatText(this, f.x, 190, '창문을 찾았다!', '#cfe6ff', 18);
      }
    });

    this.target = this.findTarget();
    if (this.target) {
      this.prompt.setText(this.targetLabel(this.target));
      this.prompt.setPosition(r.playerX, FLOOR_Y - PLAYER_H - 24);
      this.prompt.setVisible(true);
    } else {
      this.prompt.setVisible(false);
    }
  }

  private findTarget(): Target | null {
    const x = this.run.playerX;
    const m = this.map;
    const near = (tx: number) => Math.abs(tx - x) < REACH;
    const di = m.doors.findIndex((d) => !d.used && near(d.x));
    if (di >= 0) return { kind: 'door', index: di };
    const ei = m.exits.findIndex((e) => e.revealed && near(e.x));
    if (ei >= 0) return { kind: 'exit', index: ei };
    const fi = m.fakes.findIndex((f) => !f.opened && this.run.fear >= f.fearAt && (f.seen || f.marked) && near(f.x));
    if (fi >= 0) return { kind: 'fake', index: fi };
    if (Math.abs(m.stairsX - x) < 70) return { kind: 'stairs' };
    return null;
  }

  private targetLabel(t: Target): string {
    if (t.kind === 'door') {
      const shown = shownDoorKind(this.map, t.index, this.run.fear);
      return `[W] 들어가기 (${shown === '?' ? '?' : ROOMS[shown].label})`;
    }
    if (t.kind === 'exit') return `[W] ${EXIT_LABEL[this.map.exits[t.index].type]} 열기`;
    if (t.kind === 'fake') return '[W] 창문 열기';
    if (this.map.bossFloor && !this.map.bossDefeated) return '보스를 쓰러뜨려야 열린다';
    return this.run.floor >= BALANCE.floors ? '[W] 옥상으로' : '[W] 위층으로 (공포 +1)';
  }

  private interact() {
    if (this.locked || !this.target) return;
    const t = this.target;
    const r = this.run;
    if (t.kind === 'door') {
      this.go('Room', { mode: 'door', door: t.index });
    } else if (t.kind === 'exit') {
      this.go('Room', { mode: 'exit', exit: t.index });
    } else if (t.kind === 'fake') {
      const f = this.map.fakes[t.index];
      f.opened = true;
      addFear(r, 1);
      this.cameras.main.shake(200, 0.006);
      floatText(this, f.x, 200, '열어 보니 벽이다… (공포 +1)', '#c08ae0', 18);
      this.world.add(this.add.rectangle(f.x, 230, 64, 80, 0x2a2533).setStrokeStyle(2, 0x3a3346));
      drawRunHud(this, this.hud, r);
    } else {
      if (this.map.bossFloor && !this.map.bossDefeated) return;
      if (r.floor >= BALANCE.floors) {
        this.go('Room', { mode: 'roof' });
        return;
      }
      r.floorsSinceExit = this.map.exits.length > 0 ? 0 : r.floorsSinceExit + 1;
      r.floor += 1;
      r.weather = null;
      addFear(r, BALANCE.fear.perStairs);
      this.go('Floor');
    }
  }

  private go(scene: string, data?: object) {
    this.locked = true;
    this.cameras.main.fadeOut(180, 0, 0, 0);
    this.cameras.main.once('camerafadeoutcomplete', () => this.scene.start(scene, data));
  }
}
