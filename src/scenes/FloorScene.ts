import Phaser from 'phaser';
import { BALANCE } from '../balance';
import {
  applyWatchtower,
  CONTENT_LABEL,
  currentRoom,
  Door,
  EXIT_LABEL,
  FloorMap,
  generateFloor,
  knownExitIn,
  resolveDoor,
  Room,
  visionRadius,
} from '../logic/floor';
import { BOSSES, monsterById, rollMonster } from '../logic/monsters';
import { makeRng } from '../logic/rng';
import { addFear, RunState } from '../logic/run';
import { drawRunHud } from '../hud';
import { state } from '../state';
import { COLORS, floatText, H, text, W } from '../ui';

const FLOOR_Y = 440;
const CEIL_Y = 76;
const PLAYER_H = 46;
const REACH = 46;

type Target =
  | { kind: 'door'; door: Door }
  | { kind: 'content' }
  | { kind: 'exit'; index: number }
  | { kind: 'fake'; index: number }
  | { kind: 'stairs' };

/**
 * 층 탐색: 방 여러 개가 문으로 이어져 있다. 지금 있는 방 하나를 옆에서 본 모습으로 보여 준다.
 * 층에 올라오거나 문으로 방에 들어가면 항상 방 가운데에서 시작한다.
 * A/D 또는 ←→ 이동, W/↑/Space 조사. 몬스터에 닿으면 전투.
 */
export class FloorScene extends Phaser.Scene {
  private run!: RunState;
  private map!: FloorMap;
  private room!: Room;
  private player!: Phaser.GameObjects.Rectangle;
  private monster: Phaser.GameObjects.Rectangle | null = null;
  private keys!: Record<string, Phaser.Input.Keyboard.Key>;
  private world!: Phaser.GameObjects.Container;
  private hud!: Phaser.GameObjects.Container;
  private prompt!: Phaser.GameObjects.Text;
  private dark!: Phaser.GameObjects.Image;
  private darkFear = -1;
  private target: Target | null = null;
  private locked = false;
  private rng = makeRng(1);

  constructor() {
    super('Floor');
  }

  create(data?: { arrived?: 'floor' | 'door' | 'wrongDoor' }) {
    this.input.keyboard?.removeAllListeners();
    this.run = state.run!;
    this.locked = false;
    this.darkFear = -1;
    this.monster = null;
    const r = this.run;
    this.rng = makeRng((r.seed ^ Date.now()) >>> 0);
    if (!r.map || r.map.floor !== r.floor) {
      r.map = generateFloor(r.seed, r.floor, r.floorsSinceExit);
      applyWatchtower(r.map, state.meta.buildings.watchtower);
      data = { arrived: 'floor' };
    }
    this.map = r.map;
    this.room = currentRoom(this.map);
    this.room.visited = true;
    if (data?.arrived) r.playerX = this.room.width / 2; // 항상 방 가운데에서 시작
    state.meta.bestFloor = Math.max(state.meta.bestFloor, r.floor);

    this.cameras.main.setBounds(0, 0, this.room.width, H);
    this.world = this.add.container();
    this.drawRoom();

    this.player = this.add.rectangle(r.playerX, FLOOR_Y - PLAYER_H / 2, 26, PLAYER_H, COLORS.player).setStrokeStyle(2, 0xffffff).setDepth(10);
    this.cameras.main.startFollow(this.player, true, 1, 1);
    this.cameras.main.fadeIn(150);
    this.prompt = text(this, 0, 0, '', 15, '#fff', 0.5).setStroke('#000', 4).setDepth(60);

    this.dark = this.add.image(0, 0, this.darkTexture(r.fear)).setDepth(50);
    this.hud = this.add.container();
    drawRunHud(this, this.hud, r);
    const visited = this.map.rooms.filter((x) => x.visited).length;
    text(this, W - 14, 64, `가본 방 ${visited} / ${this.map.rooms.length}`, 13, COLORS.dim, 1).setOrigin(1, 0).setScrollFactor(0).setDepth(101);
    text(this, W / 2, H - 52, 'A D / ← → 이동 · W / ↑ / Space 조사 · 몬스터에 닿으면 전투', 13, COLORS.dim, 0.5).setScrollFactor(0).setDepth(101).setStroke('#000', 3);

    const banner =
      data?.arrived === 'floor'
        ? this.map.bossFloor
          ? `${r.floor}층 — 무언가 거대한 것이 있다`
          : `${r.floor}층`
        : data?.arrived === 'wrongDoor'
          ? '…어? 여기가 아닌데. (공포로 길을 잃었다)'
          : '';
    if (banner) {
      const t = text(this, W / 2, 140, banner, data?.arrived === 'floor' ? 30 : 20, data?.arrived === 'wrongDoor' ? '#c08ae0' : COLORS.gold, 0.5)
        .setScrollFactor(0)
        .setDepth(102)
        .setStroke('#000', 5);
      this.tweens.add({ targets: t, alpha: 0, delay: 1100, duration: 500, onComplete: () => t.destroy() });
    }

    const kb = this.input.keyboard!;
    this.keys = { left: kb.addKey('LEFT'), right: kb.addKey('RIGHT'), a: kb.addKey('A'), d: kb.addKey('D') };
    for (const k of ['W', 'UP', 'SPACE', 'E']) kb.on(`keydown-${k}`, () => this.interact());
  }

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

  private add_<T extends Phaser.GameObjects.GameObject>(o: T): T {
    this.world.add(o);
    return o;
  }

  private drawRoom() {
    const rm = this.room;
    const add = this.add_.bind(this);
    add(this.add.rectangle(0, CEIL_Y, rm.width, FLOOR_Y - CEIL_Y, 0x1c1924).setOrigin(0));
    for (let x = 0; x < rm.width; x += 64) {
      for (let y = CEIL_Y + 10; y < FLOOR_Y - 10; y += 40) {
        add(this.add.rectangle(x + ((y / 40) % 2) * 32, y, 60, 36, 0x221e2b).setOrigin(0));
      }
    }
    add(this.add.rectangle(0, FLOOR_Y, rm.width, 30, 0x3a3346).setOrigin(0));
    add(this.add.rectangle(0, CEIL_Y - 10, rm.width, 10, 0x3a3346).setOrigin(0));
    // 문이 없는 쪽 끝은 막힌 벽
    if (!rm.doors.some((d) => d.slot === 'left')) add(this.add.rectangle(0, CEIL_Y, 24, FLOOR_Y - CEIL_Y, 0x2a2533).setOrigin(0));
    if (!rm.doors.some((d) => d.slot === 'right')) add(this.add.rectangle(rm.width - 24, CEIL_Y, 24, FLOOR_Y - CEIL_Y, 0x2a2533).setOrigin(0));

    // 문
    for (const d of rm.doors) {
      const to = this.map.rooms[d.to];
      const label = to.visited ? `${CONTENT_LABEL[to.content]}${to.done ? ' ✓' : ''}${knownExitIn(to) ? ' · 탈출구' : ''}` : '?';
      const edge = d.slot !== 'mid';
      add(this.add.rectangle(d.x, FLOOR_Y - 55, edge ? 70 : 60, 110, edge ? 0x0d0c12 : 0x3b2a1e).setStrokeStyle(3, 0x6b5236));
      add(text(this, d.x, FLOOR_Y - 55, edge ? (d.slot === 'left' ? '◀' : '▶') : '', 20, COLORS.dim, 0.5));
      add(this.add.rectangle(d.x, FLOOR_Y - 132, Math.max(70, label.length * 13), 24, to.visited ? 0x2a2533 : 0x15131a).setStrokeStyle(1, 0x4a4258));
      add(text(this, d.x, FLOOR_Y - 132, label, 13, to.visited ? COLORS.text : COLORS.dim, 0.5));
    }

    // 계단
    if (rm.stairsX !== null) {
      for (let i = 0; i < 6; i++) add(this.add.rectangle(rm.stairsX - 50 + i * 18, FLOOR_Y - i * 22, 22, 22 + i * 22, 0x4a4258).setOrigin(0, 1));
      const locked = this.map.bossFloor && !this.map.bossDefeated;
      add(text(this, rm.stairsX, FLOOR_Y - 170, locked ? '계단 (잠김)' : this.run.floor >= BALANCE.floors ? '옥상 ↑' : '계단 ↑', 15, locked ? COLORS.bad : COLORS.text, 0.5));
    }

    this.drawContent();

    rm.exits.forEach((e) => e.revealed && this.drawExit(e.x, EXIT_LABEL[e.type], false));
    rm.fakes.forEach((f) => {
      if (f.opened) this.drawWall(f.x);
      else if (this.run.fear >= f.fearAt && f.marked) this.drawExit(f.x, '가짜 창문', true);
      else if (this.run.fear >= f.fearAt && f.seen) this.drawExit(f.x, '창문', false);
    });
  }

  private drawContent() {
    const rm = this.room;
    const add = this.add_.bind(this);
    const x = rm.contentX;
    if (rm.done) {
      if (rm.content === 'treasure') add(this.add.rectangle(x, FLOOR_Y - 16, 44, 32, 0x3a3020).setStrokeStyle(2, 0x5a4a30));
      return;
    }
    switch (rm.content) {
      case 'monster':
      case 'elite':
      case 'boss': {
        if (!rm.monsterId) rm.monsterId = rm.content === 'boss' ? (BOSSES[this.run.floor] ?? BOSSES[10]).id : rollMonster(this.rng, this.run.floor).id;
        const m = monsterById(rm.monsterId)!;
        const s = rm.content === 'boss' ? 1.8 : rm.content === 'elite' ? 1.3 : 1;
        this.monster = this.add.rectangle(x, FLOOR_Y - 30 * s, 44 * s, 60 * s, m.color).setStrokeStyle(2, rm.content === 'monster' ? 0xaa4444 : 0xffaa33).setDepth(9);
        this.world.add(this.monster);
        add(text(this, x, FLOOR_Y - 60 * s - 16, rm.content === 'elite' ? '정예' : rm.content === 'boss' ? m.name : '', 13, '#ffaa33', 0.5));
        this.tweens.add({ targets: this.monster, x: x + 70, duration: 1400 + this.rng() * 600, yoyo: true, repeat: -1, ease: 'Sine.easeInOut' });
        break;
      }
      case 'treasure':
        add(this.add.rectangle(x, FLOOR_Y - 16, 44, 32, 0x9a7a2a).setStrokeStyle(2, 0xffd966));
        add(text(this, x, FLOOR_Y - 46, '보물 상자', 13, COLORS.gold, 0.5));
        break;
      case 'rest':
        add(this.add.rectangle(x, FLOOR_Y - 12, 40, 24, 0xd9782a));
        add(text(this, x, FLOOR_Y - 42, '모닥불', 13, '#ffb070', 0.5));
        break;
      case 'shop':
        add(this.add.rectangle(x, FLOOR_Y - 26, 30, 52, 0x8a7428).setStrokeStyle(2, 0xffd966));
        add(text(this, x, FLOOR_Y - 66, '떠돌이 상인', 13, COLORS.gold, 0.5));
        break;
      case 'event':
        add(this.add.rectangle(x, FLOOR_Y - 30, 36, 60, 0x5b3f7a).setStrokeStyle(2, 0xc08ae0));
        add(text(this, x, FLOOR_Y - 72, '?', 22, '#c08ae0', 0.5));
        break;
    }
  }

  private drawExit(x: number, label: string, fakeMarked: boolean) {
    const add = this.add_.bind(this);
    add(this.add.rectangle(x, 230, 64, 80, 0x6a8fb8).setStrokeStyle(4, 0x8a7a5a));
    add(this.add.rectangle(x, 230, 4, 80, 0x8a7a5a));
    add(this.add.rectangle(x, 230, 64, 4, 0x8a7a5a));
    add(text(this, x, 286, label, 13, fakeMarked ? COLORS.bad : '#cfe6ff', 0.5));
  }

  private drawWall(x: number) {
    this.add_(this.add.rectangle(x, 230, 64, 80, 0x2a2533).setStrokeStyle(2, 0x3a3346));
    this.add_(text(this, x, 286, '벽', 12, COLORS.dim, 0.5));
  }

  update(_t: number, deltaMs: number) {
    if (this.locked) return;
    const dt = Math.min(0.05, deltaMs / 1000);
    const r = this.run;
    const rm = this.room;
    const dir = (this.keys.right.isDown || this.keys.d.isDown ? 1 : 0) - (this.keys.left.isDown || this.keys.a.isDown ? 1 : 0);
    r.playerX = Phaser.Math.Clamp(r.playerX + dir * BALANCE.floor.walkSpeed * dt, 40, rm.width - 40);
    this.player.x = r.playerX;
    this.dark.setPosition(r.playerX, FLOOR_Y - 120);
    if (this.darkFear !== r.fear) {
      this.darkFear = r.fear;
      this.dark.setTexture(this.darkTexture(r.fear));
    }

    // 몬스터에 닿으면 전투
    if (this.monster && Math.abs(this.monster.x - r.playerX) < this.monster.width / 2 + 13) {
      this.go('Room', { mode: 'content' });
      return;
    }

    const reveal = BALANCE.floor.exitRevealDistance;
    rm.exits.forEach((e) => {
      if (!e.revealed && Math.abs(e.x - r.playerX) < reveal) {
        e.revealed = true;
        this.drawExit(e.x, EXIT_LABEL[e.type], false);
        floatText(this, e.x, 190, `${EXIT_LABEL[e.type]}을 찾았다!`, '#cfe6ff', 18);
      }
    });
    rm.fakes.forEach((f) => {
      if (r.fear >= f.fearAt && !f.opened && !f.marked && !f.seen && Math.abs(f.x - r.playerX) < reveal) {
        f.seen = true;
        this.drawExit(f.x, '창문', false);
        floatText(this, f.x, 190, '창문을 찾았다!', '#cfe6ff', 18);
      }
    });

    this.target = this.findTarget();
    if (this.target) {
      this.prompt.setText(this.targetLabel(this.target)).setPosition(r.playerX, FLOOR_Y - PLAYER_H - 24).setVisible(true);
    } else {
      this.prompt.setVisible(false);
    }
  }

  private findTarget(): Target | null {
    const x = this.run.playerX;
    const rm = this.room;
    const near = (tx: number) => Math.abs(tx - x) < REACH;
    const door = rm.doors.find((d) => near(d.x));
    if (door) return { kind: 'door', door };
    if (!rm.done && ['treasure', 'rest', 'shop', 'event'].includes(rm.content) && near(rm.contentX)) return { kind: 'content' };
    const ei = rm.exits.findIndex((e) => e.revealed && near(e.x));
    if (ei >= 0) return { kind: 'exit', index: ei };
    const fi = rm.fakes.findIndex((f) => !f.opened && this.run.fear >= f.fearAt && (f.seen || f.marked) && near(f.x));
    if (fi >= 0) return { kind: 'fake', index: fi };
    if (rm.stairsX !== null && Math.abs(rm.stairsX - x) < 70) return { kind: 'stairs' };
    return null;
  }

  private targetLabel(t: Target): string {
    const rm = this.room;
    switch (t.kind) {
      case 'door':
        return '[W] 문으로 가기';
      case 'content':
        return { treasure: '[W] 상자 열기', rest: '[W] 쉬기', shop: '[W] 상인과 거래', event: '[W] 살펴보기' }[rm.content as 'treasure'] ?? '';
      case 'exit':
        return `[W] ${EXIT_LABEL[rm.exits[t.index].type]} 열기`;
      case 'fake':
        return '[W] 창문 열기';
      case 'stairs':
        if (this.map.bossFloor && !this.map.bossDefeated) return '보스를 쓰러뜨려야 열린다';
        return this.run.floor >= BALANCE.floors ? '[W] 옥상으로' : '[W] 위층으로 (공포 +1)';
    }
  }

  private interact() {
    if (this.locked || !this.target) return;
    const t = this.target;
    const r = this.run;
    const rm = this.room;
    if (t.kind === 'door') {
      const dest = resolveDoor(this.map, t.door, r.fear, this.rng);
      this.map.current = dest;
      this.go('Floor', { arrived: dest === t.door.to ? 'door' : 'wrongDoor' });
    } else if (t.kind === 'content') {
      this.go('Room', { mode: 'content' });
    } else if (t.kind === 'exit') {
      this.go('Room', { mode: 'exit', exit: t.index });
    } else if (t.kind === 'fake') {
      const f = rm.fakes[t.index];
      f.opened = true;
      addFear(r, 1);
      this.cameras.main.shake(200, 0.006);
      floatText(this, f.x, 200, '열어 보니 벽이다… (공포 +1)', '#c08ae0', 18);
      this.drawWall(f.x);
      drawRunHud(this, this.hud, r);
    } else {
      if (this.map.bossFloor && !this.map.bossDefeated) return;
      if (r.floor >= BALANCE.floors) {
        this.go('Room', { mode: 'roof' });
        return;
      }
      r.floorsSinceExit = this.map.exitCount > 0 ? 0 : r.floorsSinceExit + 1;
      r.floor += 1;
      r.weather = null;
      addFear(r, BALANCE.fear.perStairs);
      this.go('Floor', { arrived: 'floor' });
    }
  }

  private go(scene: string, data?: object) {
    this.locked = true;
    this.cameras.main.fadeOut(160, 0, 0, 0);
    this.cameras.main.once('camerafadeoutcomplete', () => this.scene.start(scene, data));
  }
}
