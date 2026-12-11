import Phaser from 'phaser';
import { BALANCE } from '../balance';
import {
  applyWatchtower,
  arrivalX,
  minimapLayout,
  clearedCount,
  CONTENT_LABEL,
  dungeonOf,
  currentRoom,
  Door,
  EXIT_LABEL,
  FloorMap,
  exitRevealDistance,
  generateFloor,
  knownExitIn,
  Room,
  stairsOpen,
  TRAIT_HINT,
  TRAIT_LABEL,
  updateCleared,
  visionRadius,
} from '../logic/floor';
import { BOSSES, monsterById, rollMonster } from '../logic/monsters';
import { makeRng } from '../logic/rng';
import { addFear, RunState } from '../logic/run';
import { drawRunHud } from '../hud';
import { saveMeta, state } from '../state';
import { COLORS, floatText, H, text, W } from '../ui';
import { fearDarkness } from '../fx';

const FLOOR_Y = 440;
const CEIL_Y = 76;
const PLAYER_H = 46;
const REACH = 46;

type Target =
  | { kind: 'door'; door: Door }
  | { kind: 'content' }
  | { kind: 'exit'; index: number }
  | { kind: 'stairs' };

/**
 * 층 탐색: 입구 홀 + 던전 3개. 지금 있는 방 하나를 옆에서 본 모습으로 보여 준다.
 * 층에 올라오면 가운데, 문으로 들어오면 지나온 문 앞에서 시작한다. 오른쪽 위에 미니맵.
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
  private keyObj: Phaser.GameObjects.Star | null = null;
  private darkFear = -1;
  private target: Target | null = null;
  private locked = false;
  private rng = makeRng(1);

  constructor() {
    super('Floor');
  }

  /** 헛것 (공포가 높으면 어둠 속에 보이는 몬스터 그림자) */
  private ghost: Phaser.GameObjects.Container | null = null;
  private ghostTimer = 0;

  create(data?: { arrived?: 'floor' | 'door'; from?: number }) {
    this.input.keyboard?.removeAllListeners();
    this.run = state.run!;
    this.locked = false;
    this.darkFear = -1;
    this.monster = null;
    this.keyObj = null;
    this.ghost = null;
    this.ghostTimer = 2 + Math.random() * BALANCE.fear.hallucinationGap;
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
    // 층에 막 올라오면 가운데, 문으로 들어오면 지나온 방으로 이어진 문 앞에서 시작
    if (data?.arrived === 'floor') r.playerX = this.room.width / 2;
    else if (data?.arrived === 'door') r.playerX = data.from !== undefined ? arrivalX(this.room, data.from) : this.room.width / 2;
    state.meta.bestFloor = Math.max(state.meta.bestFloor, r.floor);

    // 던전 클리어 (끝 방을 처리하고 돌아왔을 때) → 공포 +1
    const notes: string[] = [];
    for (const d of updateCleared(this.map)) {
      addFear(r, BALANCE.fear.perDungeonClear);
      notes.push(`'${TRAIT_LABEL[d.trait]}' 던전 클리어! (공포 +${BALANCE.fear.perDungeonClear})`);
    }
    // 어두운 던전에 처음 들어가면 공포 +1
    const dg = dungeonOf(this.map, this.room);
    if (dg && !dg.entered) {
      dg.entered = true;
      if (dg.trait === 'dark') {
        addFear(r, BALANCE.fear.darkDungeon);
        notes.push(`빛이 없다… (공포 +${BALANCE.fear.darkDungeon})`);
      }
    }

    this.cameras.main.setBounds(0, 0, this.room.width, H);
    this.world = this.add.container();
    this.drawRoom();

    this.player = this.add.rectangle(r.playerX, FLOOR_Y - PLAYER_H / 2, 26, PLAYER_H, COLORS.player).setStrokeStyle(2, 0xffffff).setDepth(10);
    this.cameras.main.startFollow(this.player, true, 1, 1);
    this.cameras.main.fadeIn(150);
    this.prompt = text(this, 0, 0, '', 15, '#fff', 0.5).setStroke('#000', 4).setDepth(60);

    this.dark = this.add.image(0, 0, fearDarkness(this, r.fear)).setDepth(50);
    this.hud = this.add.container();
    drawRunHud(this, this.hud, r);
    const where = dg
      ? `던전 '${TRAIT_LABEL[dg.trait]}' · 가본 방 ${dg.rooms.filter((id) => this.map.rooms[id].visited).length} / ${dg.rooms.length}`
      : this.map.bossFloor
        ? '입구 홀 · 보스가 계단을 막고 있다'
        : `입구 홀 · 던전 클리어 ${clearedCount(this.map)} / ${BALANCE.floor.dungeonsToClear}`;
    text(this, W - 14, 64, where, 13, COLORS.dim, 1).setOrigin(1, 0).setScrollFactor(0).setDepth(101);
    this.drawMinimap();
    text(this, W / 2, H - 52, 'A D / ← → 이동 · W / ↑ / Space 조사 · 몬스터에 닿으면 전투', 13, COLORS.dim, 0.5).setScrollFactor(0).setDepth(101).setStroke('#000', 3);

    const banner =
      data?.arrived === 'floor'
        ? this.map.bossFloor
          ? `${r.floor}층 — 무언가 거대한 것이 있다`
          : `${r.floor}층 — 던전 ${BALANCE.floor.dungeonsToClear}곳을 끝내면 계단이 열린다`
        : notes.join('\n');
    if (banner) {
      const t = text(this, W / 2, 140, banner, data?.arrived === 'floor' ? 26 : 22, COLORS.gold, 0.5)
        .setScrollFactor(0)
        .setDepth(102)
        .setStroke('#000', 5);
      this.tweens.add({ targets: t, alpha: 0, delay: 1100, duration: 500, onComplete: () => t.destroy() });
    }

    const kb = this.input.keyboard!;
    this.keys = { left: kb.addKey('LEFT'), right: kb.addKey('RIGHT'), a: kb.addKey('A'), d: kb.addKey('D') };
    for (const k of ['W', 'UP', 'SPACE', 'E']) kb.on(`keydown-${k}`, () => this.interact());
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
      const toD = dungeonOf(this.map, to);
      const exitKnown = toD ? toD.rooms.some((id) => knownExitIn(this.map.rooms[id])) : false;
      const label =
        rm.dungeon === null && toD
          ? `${TRAIT_LABEL[toD.trait]}${toD.cleared ? ' ✓' : ''}${exitKnown ? ' · 탈출구' : ''}`
          : to.dungeon === null
            ? '입구 홀'
            : to.content === 'locked' && !to.visited
              ? toD?.hasKey ? '잠긴 방 (열쇠 있음)' : '잠긴 방'
              : to.visited
                ? `${CONTENT_LABEL[to.content]}${to.done ? ' ✓' : ''}${knownExitIn(to) ? ' · 탈출구' : ''}`
                : '?';
      const edge = d.slot !== 'mid';
      const lockedDoor = to.content === 'locked' && !to.done && !toD?.hasKey && rm.dungeon !== null;
      if (rm.dungeon !== null && !edge) {
        // 던전 안의 가운데 문 = 사다리
        add(this.add.rectangle(d.x - 18, FLOOR_Y - 100, 5, 200, 0x6b5236).setOrigin(0.5));
        add(this.add.rectangle(d.x + 18, FLOOR_Y - 100, 5, 200, 0x6b5236).setOrigin(0.5));
        for (let y = FLOOR_Y - 10; y > FLOOR_Y - 200; y -= 24) add(this.add.rectangle(d.x, y, 36, 4, 0x8a6a46));
      } else {
        add(this.add.rectangle(d.x, FLOOR_Y - 55, edge ? 70 : 60, 110, edge ? 0x0d0c12 : 0x3b2a1e).setStrokeStyle(3, lockedDoor ? 0xb08a3a : 0x6b5236));
        add(text(this, d.x, FLOOR_Y - 55, lockedDoor ? '잠김' : edge ? (d.slot === 'left' ? '◀' : '▶') : '', 20, COLORS.dim, 0.5));
      }
      add(this.add.rectangle(d.x, FLOOR_Y - 132, Math.max(70, label.length * 13), 24, to.visited ? 0x2a2533 : 0x15131a).setStrokeStyle(1, 0x4a4258));
      add(text(this, d.x, FLOOR_Y - 132, label, 13, to.visited ? COLORS.text : COLORS.dim, 0.5));
    }

    // 계단
    if (rm.stairsX !== null) {
      for (let i = 0; i < 6; i++) add(this.add.rectangle(rm.stairsX - 50 + i * 18, FLOOR_Y - i * 22, 22, 22 + i * 22, 0x4a4258).setOrigin(0, 1));
      const locked = !stairsOpen(this.map);
      const lockLabel = this.map.bossFloor ? '계단 (보스가 막고 있다)' : `계단 (던전 ${clearedCount(this.map)}/${BALANCE.floor.dungeonsToClear})`;
      add(text(this, rm.stairsX, FLOOR_Y - 170, locked ? lockLabel : this.run.floor >= BALANCE.floors ? '옥상 ↑' : '계단 ↑', 15, locked ? COLORS.bad : COLORS.text, 0.5));
    }

    this.drawContent();
    if (rm.keyX !== null && rm.keyX > 0) {
      this.keyObj = add(this.add.star(rm.keyX, FLOOR_Y - 20, 4, 5, 12, 0xffd966).setStrokeStyle(1, 0x000000));
      this.tweens.add({ targets: this.keyObj, y: FLOOR_Y - 30, duration: 600, yoyo: true, repeat: -1 });
    }

    rm.exits.forEach((e) => e.revealed && this.drawExit(e.x, EXIT_LABEL[e.type]));
  }

  private drawContent() {
    const rm = this.room;
    const add = this.add_.bind(this);
    const x = rm.contentX;
    if (rm.done) {
      if (rm.content === 'trap') add(this.add.rectangle(x, FLOOR_Y - 4, 60, 8, 0x6a2a2a));
      if (rm.content === 'treasure' || rm.content === 'vault' || rm.content === 'locked') add(this.add.rectangle(x, FLOOR_Y - 16, 44, 32, 0x3a3020).setStrokeStyle(2, 0x5a4a30));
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
      case 'vault':
      case 'locked':
        add(this.add.rectangle(x, FLOOR_Y - 28, 90, 56, 0x9a7a2a).setStrokeStyle(3, 0xffd966));
        add(text(this, x, FLOOR_Y - 72, rm.content === 'locked' ? '잠긴 방의 보물' : '보물창고', 14, COLORS.gold, 0.5));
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

  /** 오른쪽 위 미니맵: 가 본 방(채움), 문만 본 방(?), 지금 방(금색). 공포가 높으면 흐려진다 */
  private drawMinimap() {
    const mm = BALANCE.minimap;
    const fear = this.run.fear;
    const { nodes, edges } = minimapLayout(this.map, this.room);
    const shown = nodes.filter((n) => n.visited || fear < mm.hideUnknownAt);
    const ids = new Set(shown.map((n) => n.id));
    const cols = Math.max(...shown.map((n) => n.col)) + 1;
    const rows = Math.max(...shown.map((n) => n.row)) + 1;
    const cw = Math.min(30, 190 / Math.max(1, cols));
    const rh = Math.min(24, 96 / Math.max(1, rows));
    const bw = cols * cw + 16;
    const bh = rows * rh + 16;
    const x0 = W - 14 - bw;
    const y0 = 84;
    const c = this.add.container(0, 0).setScrollFactor(0).setDepth(101);
    c.add(this.add.rectangle(x0, y0, bw, bh, 0x0d0c12, 0.75).setOrigin(0).setStrokeStyle(1, 0x3a3448));
    const pos = (n: { col: number; row: number }) => ({ x: x0 + 8 + n.col * cw + cw / 2, y: y0 + 8 + n.row * rh + rh / 2 });
    const byId = new Map(shown.map((n) => [n.id, n]));
    const g = this.add.graphics().lineStyle(2, 0x5a5468);
    for (const [a, b] of edges) {
      if (!ids.has(a) || !ids.has(b)) continue;
      const p = pos(byId.get(a)!);
      const q = pos(byId.get(b)!);
      g.lineBetween(p.x, p.y, q.x, q.y);
    }
    c.add(g);
    const s = Math.min(cw, rh) - 8;
    for (const n of shown) {
      const p = pos(n);
      const rm = this.map.rooms[n.id];
      const here = n.id === this.room.id;
      const dg = dungeonOf(this.map, rm);
      const cleared = this.room.dungeon === null && n.id !== 0 && dg?.cleared;
      const fill = here ? 0xe8c060 : !n.visited ? 0x1c1924 : n.id === 0 ? 0x6a6a7a : cleared ? 0x4c8a5a : 0x7a6a9a;
      c.add(this.add.rectangle(p.x, p.y, s, s, fill).setStrokeStyle(1, here ? 0xffffff : 0x8a8098));
      if (!n.visited) c.add(text(this, p.x, p.y, '?', 11, COLORS.dim).setOrigin(0.5));
      else if (n.id === 0 && !here) c.add(text(this, p.x, p.y, '홀', 10, '#fff').setOrigin(0.5));
    }
    c.setAlpha(Math.max(mm.minAlpha, 1 - Math.max(0, fear - mm.fadeFrom) * mm.fadePerFear));
  }

  private drawExit(x: number, label: string) {
    const add = this.add_.bind(this);
    add(this.add.rectangle(x, 230, 64, 80, 0x6a8fb8).setStrokeStyle(4, 0x8a7a5a));
    add(this.add.rectangle(x, 230, 4, 80, 0x8a7a5a));
    add(this.add.rectangle(x, 230, 64, 4, 0x8a7a5a));
    add(text(this, x, 286, label, 13, '#cfe6ff', 0.5));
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
      this.dark.setTexture(fearDarkness(this, r.fear));
    }

    // 몬스터에 닿으면 전투
    if (this.monster && Math.abs(this.monster.x - r.playerX) < this.monster.width / 2 + 13) {
      this.go('Room', { mode: 'content' });
      return;
    }

    // 열쇠 줍기
    if (this.keyObj && rm.keyX !== null && Math.abs(rm.keyX - r.playerX) < 30) {
      const d = dungeonOf(this.map, rm);
      if (d) d.hasKey = true;
      rm.keyX = null;
      this.keyObj.destroy();
      this.keyObj = null;
      floatText(this, r.playerX, FLOOR_Y - 90, '열쇠를 주웠다! 잠긴 방을 열 수 있다', COLORS.gold, 18);
    }
    // 함정: 들어가기 전엔 안 보이고, 밟으면 터진다
    if (rm.content === 'trap' && !rm.done && Math.abs(rm.contentX - r.playerX) < 26) {
      rm.done = true;
      const dmg = Math.round(BALANCE.floor.trapBase + BALANCE.floor.trapPerFloor * r.floor);
      r.hp = Math.max(1, r.hp - dmg);
      this.cameras.main.shake(180, 0.01);
      this.cameras.main.flash(120, 180, 40, 40);
      floatText(this, r.playerX, FLOOR_Y - 90, `함정! 체력 -${dmg}`, '#ff6b6b', 20);
      this.add_(this.add.rectangle(rm.contentX, FLOOR_Y - 4, 60, 8, 0x6a2a2a));
      drawRunHud(this, this.hud, r);
    }

    // 공포가 높을수록 더 가까이 가야 보인다
    const reveal = exitRevealDistance(r.fear);
    rm.exits.forEach((e) => {
      if (!e.revealed && Math.abs(e.x - r.playerX) < reveal) {
        e.revealed = true;
        this.drawExit(e.x, EXIT_LABEL[e.type]);
        floatText(this, e.x, 190, `${EXIT_LABEL[e.type]}을 찾았다!`, '#cfe6ff', 18);
      }
    });

    this.updateGhost(dt);

    this.target = this.findTarget();
    if (this.target) {
      this.prompt.setText(this.targetLabel(this.target));
      const cam = this.cameras.main;
      const half = this.prompt.width / 2 + 12;
      this.prompt.setPosition(Phaser.Math.Clamp(r.playerX, cam.scrollX + half, cam.scrollX + W - half), FLOOR_Y - PLAYER_H - 24).setVisible(true);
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
    if (!rm.done && ['treasure', 'vault', 'locked', 'rest', 'shop', 'event'].includes(rm.content) && near(rm.contentX)) return { kind: 'content' };
    const ei = rm.exits.findIndex((e) => e.revealed && near(e.x));
    if (ei >= 0) return { kind: 'exit', index: ei };
    if (rm.stairsX !== null && Math.abs(rm.stairsX - x) < 70) return { kind: 'stairs' };
    return null;
  }

  private targetLabel(t: Target): string {
    const rm = this.room;
    switch (t.kind) {
      case 'door': {
        const to = this.map.rooms[t.door.to];
        const d = dungeonOf(this.map, to);
        if (rm.dungeon === null && d) return `[W] 던전 들어가기 — ${TRAIT_HINT[d.trait]}${d.cleared ? ' (클리어)' : ''}`;
        if (to.dungeon === null) return '[W] 입구 홀로';
        if (to.content === 'locked' && !to.done && !d?.hasKey) return '잠겨 있다. 이 던전 어딘가에 열쇠가 있다';
        return t.door.slot === 'mid' ? '[W] 사다리 타기' : '[W] 문으로 가기';
      }
      case 'content':
        return { treasure: '[W] 상자 열기', vault: '[W] 보물창고 열기', locked: '[W] 보물 열기', rest: '[W] 쉬기', shop: '[W] 상인과 거래', event: '[W] 살펴보기' }[rm.content as 'treasure'] ?? '';
      case 'exit':
        return `[W] ${EXIT_LABEL[rm.exits[t.index].type]} 열기`;
      case 'stairs':
        if (!stairsOpen(this.map)) return this.map.bossFloor ? '보스를 쓰러뜨려야 열린다' : `던전 ${BALANCE.floor.dungeonsToClear}곳을 끝내야 열린다 (${clearedCount(this.map)}/${BALANCE.floor.dungeonsToClear})`;
        return this.run.floor >= BALANCE.floors ? '[W] 옥상으로' : '[W] 위층으로 (공포 +1)';
    }
  }

  private interact() {
    if (this.locked || !this.target) return;
    const t = this.target;
    const r = this.run;
    if (t.kind === 'door') {
      const to = this.map.rooms[t.door.to];
      const d = dungeonOf(this.map, to);
      if (to.dungeon !== null && to.content === 'locked' && !to.done && !d?.hasKey && this.room.dungeon !== null) return;
      const from = this.map.current;
      this.map.current = t.door.to;
      this.go('Floor', { arrived: 'door', from });
    } else if (t.kind === 'content') {
      this.go('Room', { mode: 'content' });
    } else if (t.kind === 'exit') {
      this.go('Room', { mode: 'exit', exit: t.index });
    } else {
      if (!stairsOpen(this.map)) return;
      if (r.floor >= BALANCE.floors) {
        this.go('Room', { mode: 'roof' });
        return;
      }
      r.floorsSinceExit = this.map.exitCount > 0 ? 0 : r.floorsSinceExit + 1;
      r.floor += 1;
      r.weather = null;
      // 올라가 본 층은 다음부터 마을에서 바로 시작할 수 있다
      if (r.floor > state.meta.unlockedFloor) {
        state.meta.unlockedFloor = r.floor;
        saveMeta();
      }
      addFear(r, BALANCE.fear.perStairs);
      this.go('Floor', { arrived: 'floor' });
    }
  }

  /** 헛것: 시야 끝 어둠 속에 몬스터 그림자가 나타났다가, 다가가면 아무것도 없다 */
  private updateGhost(dt: number) {
    const r = this.run;
    const f = BALANCE.fear;
    if (r.fear < f.hallucinationFrom) return;
    if (this.ghost) {
      const dx = Math.abs(this.ghost.x - r.playerX);
      if (dx < 120 && !this.ghost.getData('fading')) {
        this.ghost.setData('fading', true);
        floatText(this, this.ghost.x, FLOOR_Y - 90, '…아무것도 없다', '#c08ae0', 16);
        this.tweens.add({ targets: this.ghost, alpha: 0, duration: 250, onComplete: () => this.ghost?.destroy() });
        this.ghost = null;
      }
      return;
    }
    this.ghostTimer -= dt * (1 + (r.fear - f.hallucinationFrom) * 0.25);
    if (this.ghostTimer > 0) return;
    this.ghostTimer = f.hallucinationGap * (0.5 + Math.random());
    const dist = visionRadius(r.fear) * (0.7 + Math.random() * 0.25);
    const side = Math.random() < 0.5 ? -1 : 1;
    let gx = r.playerX + side * dist;
    if (gx < 60 || gx > this.room.width - 60) gx = r.playerX - side * dist;
    if (gx < 60 || gx > this.room.width - 60) return;
    const body = this.add.rectangle(0, 0, 46, 64, 0x0a080c).setStrokeStyle(1, 0x2a1a2a);
    const e1 = this.add.rectangle(-9, -18, 6, 4, 0xd03030);
    const e2 = this.add.rectangle(9, -18, 6, 4, 0xd03030);
    this.ghost = this.add.container(gx, FLOOR_Y - 32, [body, e1, e2]).setDepth(9).setAlpha(0);
    this.tweens.add({ targets: this.ghost, alpha: 1, duration: 600 });
    const g = this.ghost;
    this.time.delayedCall(2600 + Math.random() * 1500, () => {
      if (this.ghost !== g) return;
      this.tweens.add({ targets: g, alpha: 0, duration: 500, onComplete: () => g.destroy() });
      this.ghost = null;
    });
  }

  private go(scene: string, data?: object) {
    this.locked = true;
    this.cameras.main.fadeOut(160, 0, 0, 0);
    this.cameras.main.once('camerafadeoutcomplete', () => this.scene.start(scene, data));
  }
}
