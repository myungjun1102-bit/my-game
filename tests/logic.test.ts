import { describe, expect, it } from 'vitest';
import { BALANCE } from '../src/balance';
import {
  autoBattle,
  BattleCtx,
  beatInterval,
  canUseSkill,
  comboMult,
  nodeAlpha,
  nodeHideChance,
  partOdds,
  pressAttack,
  useAction,
  intentHideChance,
  parryWindow,
  partsForgotten,
  pressParry,
  startBattle,
  tick,
} from '../src/logic/combat';
import { applyWatchtower, arrivalX, minimapLayout, exitRevealDistance, generateFloor, stairsOpen, updateCleared, visionRadius } from '../src/logic/floor';
import { craft, enhanceCost, recipeById, RECIPES, rollScroll, START_RECIPES } from '../src/logic/items';
import { bagWeight, battleDrops, canReceive, dropGrade, mergeUp, nextGrade, exchange, exchangeQuote, MATERIALS, payValue } from '../src/logic/materials';
import { BOSSES, MONSTERS, enemyBaseStats } from '../src/logic/monsters';
import { makeRng } from '../src/logic/rng';
import {
  addFear,
  canDeploy,
  fallParams,
  gaugeMult,
  maxDeployWeight,
  newRun,
  playerStats,
  rollHiddenEntrance,
  settleEscape,
  skillsOf,
  totalWeight,
} from '../src/logic/run';
import { build, craftItem, defaultSave, enhanceItem, loadSave, toggleEquip, unlockedCanopies, writeSave } from '../src/logic/save';
import { gustAccel, rollWeather, WEATHERS } from '../src/logic/weather';

const meta = () => defaultSave();
const rat = MONSTERS.find((m) => m.id === 'rat')!;
const soldier = MONSTERS.find((m) => m.id === 'soldier')!;
const doctor = MONSTERS.find((m) => m.id === 'doctor')!;
const ctx = (over: Partial<BattleCtx> = {}): BattleCtx => ({ rng: () => 0.99, fear: 0, known: {}, gaugeMult: 1, ...over });

describe('player', () => {
  it('starts with the design-doc stats and a crafted common sword', () => {
    const m = meta();
    const run = newRun(m, 1);
    expect(playerStats(run, m)).toEqual({ hp: 100, atk: 15, def: 0, speed: 10 });
    expect(skillsOf(run)).toEqual(['slash', 'thrust']);
  });

  it('weight slows the gauge by 10% per 5 kg', () => {
    expect(gaugeMult(4)).toBe(1);
    expect(gaugeMult(5)).toBeCloseTo(0.9);
    expect(gaugeMult(14)).toBeCloseTo(0.8);
    expect(gaugeMult(500)).toBe(BALANCE.combat.minGaugeMult);
  });

  it('materials add weight, ghost silk lightens', () => {
    const run = newRun(meta(), 1);
    run.materials = { iron: 3, bone: 2 };
    expect(totalWeight(run)).toBe(4 + 3 + 1);
    run.silk = true;
    expect(totalWeight(run)).toBe(8 + BALANCE.fall.hidden.silkWeight);
  });

  it('fear is clamped 0..10', () => {
    const run = newRun(meta(), 1);
    addFear(run, 50);
    expect(run.fear).toBe(10);
    addFear(run, -50);
    expect(run.fear).toBe(0);
  });
});

describe('rhythm battle', () => {
  const ps = { hp: 100, atk: 10, def: 0, speed: 10 };
  const runUntil = (b: ReturnType<typeof startBattle>, c: BattleCtx, cond: () => boolean) => {
    for (let i = 0; i < 2000 && !cond(); i++) tick(b, 0.02, c);
  };
  /** 다음 노드가 판정 칸에 닿는 순간까지 시간을 보낸다 (+off초) */
  const toNode = (b: ReturnType<typeof startBattle>, c: BattleCtx, off = 0) => {
    runUntil(b, c, () => b.nodes.some((n) => !n.done));
    const n = b.nodes.find((x) => !x.done)!;
    tick(b, n.t + off - b.time, c);
  };

  it('the rhythm starts with my first attack; nodes follow on the beat', () => {
    expect(beatInterval(10, 1)).toBeCloseTo(BALANCE.rhythm.baseBeat);
    expect(beatInterval(10, 0.5)).toBeCloseTo(BALANCE.rhythm.baseBeat * 2);
    expect(beatInterval(5, 1)).toBeCloseTo(BALANCE.rhythm.baseBeat * 2);
    const c = ctx();
    const b = startBattle(ps, 100, rat, 1, false, [], c);
    tick(b, 2, c);
    expect(b.nodes).toHaveLength(0);
    const hp = b.e.hp;
    const res = pressAttack(b, c);
    expect(res.logs[0].judge).toBe('start');
    expect(b.e.hp).toBeLessThan(hp);
    expect(b.rhythmOn).toBe(true);
    tick(b, 0.7, c);
    const ts = b.nodes.map((n) => n.t);
    expect(ts[0]).toBeCloseTo(2 + b.beat);
    expect(ts[1] - ts[0]).toBeCloseTo(b.beat);
  });

  it('hitting a node: perfect > good, combo grows and fills MP', () => {
    const c = ctx({ rng: () => 0.99 });
    const b = startBattle({ ...ps, speed: 1 }, 100, soldier, 1, false, [], c);
    b.e.def = 0;
    pressAttack(b, c);
    toNode(b, c);
    const hp0 = b.e.hp;
    const mp0 = b.mp;
    const r1 = pressAttack(b, c);
    expect(r1.logs[0].judge).toBe('perfect');
    expect(b.combo).toBe(2);
    expect(b.mp).toBe(mp0 + BALANCE.rhythm.mpPerfect);
    const perfectDmg = hp0 - b.e.hp;
    toNode(b, c, BALANCE.rhythm.goodWindow - 0.01);
    const hp1 = b.e.hp;
    expect(pressAttack(b, c).logs[0].judge).toBe('good');
    expect(hp1 - b.e.hp).toBeLessThan(perfectDmg + 1);
    expect(b.combo).toBe(3);
    expect(comboMult(100)).toBe(1 + BALANCE.rhythm.comboMax);
  });

  it('off-beat attacks still hit, but very weakly, and break the combo; mashing is limited', () => {
    const c = ctx({ rng: () => 0.99 });
    const b = startBattle(ps, 100, soldier, 1, false, [], c);
    b.e.def = 0;
    b.e.hp = b.e.maxHp = 1000;
    pressAttack(b, c);
    toNode(b, c);
    pressAttack(b, c);
    const onBeat = 1000 - b.e.hp;
    expect(b.combo).toBe(2);
    tick(b, b.beat / 2 + 0.01, c);
    const hp = b.e.hp;
    expect(pressAttack(b, c).logs[0].judge).toBe('off');
    expect(hp - b.e.hp).toBeGreaterThan(0);
    expect(hp - b.e.hp).toBeLessThan(onBeat / 3);
    expect(b.combo).toBe(0);
    // 틀리면 1초 동안 공격 불가
    tick(b, BALANCE.rhythm.offbeatLock - 0.05, c);
    const hp2 = b.e.hp;
    expect(pressAttack(b, c).logs).toHaveLength(0);
    expect(b.e.hp).toBe(hp2);
  });

  it('mashing is much weaker than keeping the beat', () => {
    const fight = (onBeat: boolean) => {
      const c = ctx({ rng: () => 0.99 });
      const b = startBattle({ ...ps, atk: 100 }, 100, soldier, 1, false, [], c);
      b.e.def = 0;
      b.e.hp = b.e.maxHp = 100000;
      b.e.speed = 0;
      for (let i = 0; i < 1000; i++) {
        tick(b, 0.01, c);
        const n = b.nodes.find((x) => !x.done && Math.abs(x.t - b.time) < 0.006);
        if (!b.rhythmOn || (onBeat ? n : true)) pressAttack(b, c);
      }
      return 100000 - b.e.hp;
    };
    expect(fight(true)).toBeGreaterThan(fight(false) * 2.5);
  });

  it('missing several nodes in a row stops the rhythm until I attack again', () => {
    const c = ctx();
    const b = startBattle(ps, 100, rat, 1, false, [], c);
    b.e.hp = b.e.maxHp = 1000;
    pressAttack(b, c);
    tick(b, b.beat * (BALANCE.rhythm.stopAfterMisses + 0.5), c);
    expect(b.rhythmOn).toBe(false);
    expect(pressAttack(b, c).logs[0].judge).toBe('start');
  });

  it('skills fire right away whenever there is MP, off the beat', () => {
    const c = ctx();
    const b = startBattle(ps, 100, soldier, 1, false, ['slash', 'thrust'], c);
    b.mp = 30;
    expect(canUseSkill(b, 'thrust')).toBe(false);
    const hp = b.e.hp;
    useAction(b, { type: 'skill', skill: 'slash' }, c);
    expect(b.e.hp).toBeLessThan(hp);
    expect(b.mp).toBe(5);
    const hp2 = b.e.hp;
    useAction(b, { type: 'skill', skill: 'slash' }, c);
    expect(b.e.hp).toBe(hp2);
  });

  it('aim: even when unknown, 60% weak when recorded, 80% after looking', () => {
    const b = startBattle(ps, 100, rat, 1, false, [], ctx());
    expect(partOdds(b, ctx()).head).toBeCloseTo(1 / 3);
    expect(partOdds(b, ctx({ known: { head: 'weak' } })).head).toBeCloseTo(0.6);
    b.revealed = true;
    expect(partOdds(b, ctx({ known: { head: 'weak' } })).head).toBeCloseTo(0.8);
  });
  it('weak hit is recorded and lowers fear', () => {
    const c = ctx({ rng: () => 0 });
    const b = startBattle(ps, 100, rat, 1, false, [], c);
    const res = useAction(b, { type: 'skill', skill: 'punch' }, c);
    expect(res.discovered).toEqual([{ part: 'head', reaction: 'weak' }]);
    expect(res.fearDelta).toBe(-BALANCE.fear.weakHitReduce);
  });
  it('parry in the window: no damage, counter, enemy gauge pushed back, MP', () => {
    const c = ctx();
    const b = startBattle({ ...ps, speed: 1 }, 100, rat, 1, false, [], c);
    b.intent = 'attack';
    b.intentHidden = false;
    runUntil(b, c, () => !!b.attack);
    runUntil(b, c, () => b.attack!.t <= parryWindow(0) / 2);
    const eHp = b.e.hp;
    const mp = b.mp;
    const res = pressParry(b, c);
    expect(res.logs.some((l) => l.kind === 'parry')).toBe(true);
    expect(b.freezeT).toBe(0);
    expect(b.attack).toBeNull();
    expect(b.e.hp).toBeLessThan(eHp);
    expect(b.p.hp).toBe(100);
    expect(b.eGauge).toBeLessThan(0);
    expect(b.mp).toBe(mp + BALANCE.rhythm.mpParry);
  });

  it('a missed parry opens me up: no attacks, and x1.5 if hit meanwhile', () => {
    const c = ctx();
    const b = startBattle({ ...ps, speed: 1 }, 100, rat, 1, false, [], c);
    b.intent = 'attack';
    expect(pressParry(b, c).logs[0].kind).toBe('miss');
    tick(b, 0.2, c);
    const hp = b.e.hp;
    expect(pressAttack(b, c).logs[0].judge).toBe('miss');
    expect(b.e.hp).toBe(hp);
    b.attack = { intent: 'attack', hidden: false, t: 0.01, total: 1, early: false };
    tick(b, 0.05, c);
    expect(100 - b.p.hp).toBe(Math.round(Math.max(1, Math.round(b.e.atk)) * BALANCE.combat.earlyMult));
  });

  it('a successful parry staggers the enemy and gives me momentum (+damage)', () => {
    const c = ctx();
    const b = startBattle(ps, 100, soldier, 1, false, [], c);
    b.e.def = 0;
    b.mp = 100;
    useAction(b, { type: 'skill', skill: 'punch' }, c);
    const plain = b.e.maxHp - b.e.hp;
    b.attack = { intent: 'attack', hidden: false, t: 0.05, total: 1, early: false };
    pressParry(b, c);
    expect(b.staggerT).toBe(BALANCE.combat.parryBuffTime);
    expect(b.momentumT).toBe(BALANCE.combat.parryBuffTime);
    const hp = b.e.hp;
    b.lastPart = null;
    useAction(b, { type: 'skill', skill: 'punch' }, c);
    expect(hp - b.e.hp).toBeGreaterThan(plain);
  });

  it('smart enemies parry the same part hit three times in a row', () => {
    const c = ctx({ rng: () => 0 });
    const b = startBattle(ps, 100, doctor, 1, false, [], c);
    const hit = () => {
      b.attack = null;
      b.mp = 100;
      return useAction(b, { type: 'skill', skill: 'punch' }, c);
    };
    hit();
    hit();
    const hp = b.e.hp;
    const res = hit();
    expect(b.e.hp).toBe(hp);
    expect(res.logs.some((l) => l.kind === 'enemyParry')).toBe(true);
  });
  it('look reveals; tear costs canopy durability', () => {
    const c = ctx();
    const b = startBattle(ps, 100, rat, 1, false, [], c);
    useAction(b, { type: 'look' }, c);
    expect(b.revealed).toBe(true);
    b.attack = { intent: 'tear', hidden: false, t: 0.01, total: 1, early: false };
    expect(tick(b, 0.05, c).canopyDelta).toBe(-1);
  });
  it('fear fades nodes and then hides some', () => {
    expect(nodeAlpha(0)).toBe(1);
    expect(nodeAlpha(10)).toBeLessThan(0.6);
    expect(nodeHideChance(5)).toBe(0);
    expect(nodeHideChance(10)).toBeGreaterThan(0.3);
  });
  it('fear narrows the parry window, hides intents, can blank out the bestiary', () => {
    expect(parryWindow(10)).toBeLessThan(parryWindow(0));
    expect(parryWindow(100)).toBe(BALANCE.combat.parryWindowMin);
    expect(intentHideChance(0, false)).toBe(0);
    expect(intentHideChance(10, false)).toBeGreaterThan(0.5);
    expect(intentHideChance(10, true)).toBeLessThan(intentHideChance(10, false));
    expect(partsForgotten(10, false)).toBe(true);
    expect(partsForgotten(10, true)).toBe(false);
  });

  it('enemy stats follow the doc curve', () => {
    expect(enemyBaseStats(1, { ...rat, hpMult: 1, atkMult: 1 }, false)).toMatchObject({ hp: BALANCE.enemy.hpBase, atk: BALANCE.enemy.atkBase });
    expect(enemyBaseStats(10, { ...rat, hpMult: 1, atkMult: 1 }, false).hp).toBeGreaterThan(400);
  });

  it('a fresh hero with a sword beats a floor-1 rat', () => {
    const m = meta();
    const run = newRun(m, 1);
    const c = ctx({ rng: makeRng(4) });
    const b = startBattle(playerStats(run, m), run.hp, rat, 1, false, skillsOf(run), c);
    expect(autoBattle(b, skillsOf(run), c).over).toBe('win');
  });

  it('every monster has exactly one weak part and a drop on every part', () => {
    for (const mo of [...MONSTERS, ...Object.values(BOSSES)]) {
      expect(mo.parts.filter((p) => p.reaction === 'weak')).toHaveLength(1);
      for (const p of mo.parts) expect(MATERIALS[p.drop]).toBeDefined();
    }
  });
});

describe('materials and crafting', () => {
  it('drops depend on the killing part; elites drop more', () => {
    const a = battleDrops('lens', 'feather', 1, 'combat', () => 0.99);
    expect(a).toEqual({ lens: 1, feather: 1 });
    const e = battleDrops('lens', 'feather', 1, 'elite', () => 0);
    expect(e.lens).toBe(2);
    expect(e.core).toBe(1);
  });

  it('shop pays with the cheapest-per-kg materials first', () => {
    const bag = { iron: 3, core: 1 };
    expect(payValue(bag, 6)).toBe(true);
    expect(bag).toEqual({ iron: 1, core: 1 });
    expect(payValue(bag, 100)).toBe(false);
  });

  it('crafting needs a known recipe, materials and smithy level', () => {
    const s = meta();
    expect(craftItem(s, 'sword_c')).toBeNull();
    s.materials = { iron: 2, bone: 2 };
    expect(craftItem(s, 'sword_c')?.atk).toBe(5);
    expect(s.materials).toEqual({ iron: 0, bone: 0 });
    s.recipes.push('sword_r');
    s.materials = { iron: 9, sinew: 9, lens: 9 };
    s.buildings.smithy = 1;
    expect(craftItem(s, 'sword_r')).toBeNull(); // 희귀는 괜찮은 등급 재료가 필요
    s.buildings.smithy = 0;
    s.materials = { iron2: 9, sinew2: 9, lens: 9 };
    expect(craftItem(s, 'sword_r')).toBeNull();
    s.buildings.smithy = 1;
    expect(craftItem(s, 'sword_r')?.atk).toBe(12);
  });

  it('enhancing adds stats and weight, capped by smithy level', () => {
    const s = meta();
    const uid = s.inventory[0].uid;
    s.materials = { iron: 99, bone: 99 };
    expect(enhanceItem(s, uid, enhanceCost(s.inventory[0]))).toBe(false);
    s.buildings.smithy = 1;
    expect(enhanceItem(s, uid, enhanceCost(s.inventory[0]))).toBe(true);
    expect(s.inventory[0].atk).toBeGreaterThan(5);
    expect(s.inventory[0].weight).toBe(4 + BALANCE.town.enhanceWeight);
    expect(s.inventory[0].uid).toBe(uid);
  });

  it('loadout: equip toggles; the run uses copies', () => {
    const s = meta();
    const armor = craft(recipeById('armor_c'));
    s.inventory.push(armor);
    toggleEquip(s, armor.uid);
    const run = newRun(s, 1);
    expect(run.equipment.armor?.def).toBe(2);
    toggleEquip(s, armor.uid);
    expect(s.loadout.armor).toBeUndefined();
  });

  it('scrolls register only on escape; materials go to the stash', () => {
    const s = meta();
    const run = newRun(s, 1);
    run.materials = { bone: 3 };
    run.scrolls = ['spear_c', 'spear_c'];
    expect(settleEscape(run, s)).toEqual(['spear_c']);
    expect(s.recipes).toContain('spear_c');
    expect(s.materials.bone).toBe(3);
  });

  it('scroll rolls only unknown recipes, better ones higher up', () => {
    const low = rollScroll(makeRng(1), 1, START_RECIPES)!;
    expect(recipeById(low).rarity).toBe('common');
    expect(rollScroll(makeRng(1), 20, RECIPES.map((r) => r.id))).toBeNull();
  });
});

describe('floor map', () => {
  it('hall with 3 doors into 3 branching dungeons of 6-8 rooms; deepest room is an elite or a vault', () => {
    for (let s = 0; s < 40; s++) {
      const m = generateFloor(s, 3, 0);
      expect(m.dungeons).toHaveLength(3);
      expect(m.rooms[0].doors).toHaveLength(3);
      expect(new Set(m.dungeons.map((d) => d.trait)).size).toBe(3);
      for (const d of m.dungeons) {
        expect(d.rooms.length).toBeGreaterThanOrEqual(6);
        expect(d.rooms.length).toBeLessThanOrEqual(8);
        expect(['elite', 'vault']).toContain(m.rooms[d.final].content);
        // 모든 방에 갈 수 있다 (홀에서 출발)
        const seen = new Set([d.rooms[0]]);
        const q = [d.rooms[0]];
        while (q.length) for (const dr of m.rooms[q.shift()!].doors) if (dr.to !== 0 && !seen.has(dr.to)) (seen.add(dr.to), q.push(dr.to));
        expect(seen.size).toBe(d.rooms.length);
        // 잠긴 방이 있으면 열쇠가 다른 방에 있다
        if (d.locked !== null) {
          expect(m.rooms[d.locked].doors).toHaveLength(1);
          expect(d.rooms.filter((id) => (m.rooms[id].keyX ?? 0) > 0)).toHaveLength(1);
        }
      }
      for (const r of m.rooms) {
        expect(new Set(r.doors.map((d) => d.slot)).size === r.doors.length || r.dungeon === null).toBe(true);
        for (const d of r.doors) {
          expect(m.rooms[d.to].doors.some((x) => x.to === r.id)).toBe(true);
          expect(Math.abs(d.x - r.width / 2)).toBeGreaterThan(100);
        }
        // 탈출구는 탈출 방에만
        if (r.exits.length) expect(r.content).toBe('exitroom');
      }
    }
  });

  it('start floor: any floor reached by stairs', () => {
    const s = defaultSave();
    s.startFloor = 4;
    expect(newRun(s, 1).floor).toBe(1);
    s.unlockedFloor = 6;
    expect(newRun(s, 1).floor).toBe(4);
  });

  it('stairs open after clearing 2 dungeons (boss floors: after the boss)', () => {
    const m = generateFloor(3, 2, 0);
    expect(stairsOpen(m)).toBe(false);
    for (const d of m.dungeons.slice(0, 2)) m.rooms[d.final].done = true;
    expect(updateCleared(m)).toHaveLength(2);
    expect(updateCleared(m)).toHaveLength(0);
    expect(stairsOpen(m)).toBe(true);
    const b = generateFloor(1, 5, 5);
    expect(b.rooms[0].content).toBe('boss');
    expect(stairsOpen(b)).toBe(false);
    b.bossDefeated = true;
    expect(stairsOpen(b)).toBe(true);
  });

  it('guarantees an exit after a floor without one', () => {
    for (let s = 0; s < 30; s++) expect(generateFloor(s, 5, 1).exitCount).toBeGreaterThan(0);
  });

  it('10 floors with bosses on 5 and 10', () => {
    expect(BALANCE.floors).toBe(10);
    expect(BOSSES[5]).toBeDefined();
    expect(BOSSES[10]).toBeDefined();
  });

  it('watchtower reveals exits; fear shrinks vision and how far exits can be spotted', () => {
    const m = generateFloor(7, 4, 2);
    applyWatchtower(m, 1);
    expect(m.rooms.flatMap((r) => r.exits)[0].revealed).toBe(true);
    expect(visionRadius(10)).toBeLessThan(visionRadius(0));
    expect(exitRevealDistance(8)).toBeLessThan(exitRevealDistance(0));
  });
});

describe('fall and weight', () => {
  it('no penalty up to the optimal weight, then +5% / -5% per kg', () => {
    expect(fallParams(5, 0).fallSpeed).toBe(fallParams(5, 15).fallSpeed);
    const heavy = fallParams(5, 19);
    expect(heavy.fallSpeed).toBeCloseTo(BALANCE.fall.baseFallSpeed * 1.2);
    expect(heavy.steerFactor).toBeCloseTo(0.8);
    expect(fallParams(5, 15, 'wide').fallSpeed).toBe(fallParams(5, 25, 'wide').fallSpeed);
  });

  it('cannot open above 1.5x', () => {
    const run = newRun(meta(), 1);
    run.equipment = {};
    run.materials = { iron: maxDeployWeight() };
    expect(canDeploy(run)).toBe(true);
    run.materials.iron! += 1;
    expect(canDeploy(run)).toBe(false);
    expect(bagWeight(run.materials)).toBe(maxDeployWeight() + 1);
  });

  it('hidden entrance range', () => {
    expect(rollHiddenEntrance(BALANCE.fall.hidden.minFloor - 1, () => 0)).toBeNull();
    const at = rollHiddenEntrance(5, () => 0.01)!;
    expect(at).toBeGreaterThanOrEqual(BALANCE.fall.hidden.minProgress);
  });

  it('weather', () => {
    const rng = makeRng(9);
    for (let i = 0; i < 20; i++) expect(WEATHERS[rollWeather(rng)]).toBeDefined();
    expect(gustAccel(5, 20)).toBeLessThan(gustAccel(5, 0));
  });
});

describe('town and save', () => {
  it('buildings cost materials and unlock canopies', () => {
    const s = defaultSave();
    s.materials = { bone: 4, hide: 4, iron: 4, sinew: 3, lens: 2 };
    expect(build(s, 'workshop')).toBe(true);
    expect(build(s, 'workshop')).toBe(true);
    expect(build(s, 'workshop')).toBe(false);
    expect(unlockedCanopies(s)).toEqual(['basic', 'sturdy', 'wide']);
  });

  it('round trips', () => {
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    const s = defaultSave();
    s.bestiary.rat = { parts: { head: 'weak' }, kills: 2 };
    writeSave(s, storage);
    const back = loadSave(storage);
    expect(back.bestiary.rat.kills).toBe(2);
    expect(back.inventory[0].name).toBe('일반 검');
  });
});

describe('room arrival and minimap', () => {
  it('starts in front of the door leading back, inside the room', () => {
    const map = generateFloor(7, 3, 0);
    for (const room of map.rooms.filter((r) => r.dungeon !== null)) {
      for (const d of room.doors) {
        const x = arrivalX(room, d.to);
        expect(Math.abs(x - d.x)).toBe(BALANCE.floor.arriveOffset);
        expect(Math.abs(x - room.width / 2)).toBeLessThan(Math.abs(d.x - room.width / 2) + 1);
      }
    }
  });
  it('keeps monsters and traps away from doors', () => {
    for (let seed = 1; seed < 30; seed++) {
      const map = generateFloor(seed, 4, 0);
      for (const r of map.rooms.filter((r) => r.dungeon !== null && ['monster', 'elite', 'trap'].includes(r.content))) {
        const fallback = Math.round(r.width / 2 + 200);
        if (r.contentX === fallback) continue;
        for (const d of r.doors) expect(Math.abs(d.x - r.contentX)).toBeGreaterThan(BALANCE.floor.dangerDoorGap);
      }
    }
  });
  it('minimap shows visited rooms and their unseen neighbours only', () => {
    const map = generateFloor(11, 2, 0);
    const dg = map.dungeons[0];
    const entry = map.rooms[dg.rooms[0]];
    entry.visited = true;
    const { nodes } = minimapLayout(map, entry);
    const ids = nodes.map((n) => n.id).sort((a, b) => a - b);
    const expected = [0, entry.id, ...entry.doors.map((d) => d.to).filter((t) => t !== 0)].sort((a, b) => a - b);
    expect(ids).toEqual(expected);
    expect(nodes.find((n) => n.id === entry.id)!.col).toBe(1);
    const hall = minimapLayout(map, map.rooms[0]);
    expect(hall.nodes.length).toBe(1 + map.dungeons.length);
  });
});

describe('material exchange', () => {
  it('gives 60% of the value, rounded down', () => {
    // 뼛조각 10개 = 가치 20 → 12 → 힘줄(5) 2개, 2 버려짐
    const q = exchangeQuote({ bone: 10 }, 'sinew');
    expect(q).toEqual({ value: 20, receive: 2, waste: 2 });
    const stash = { bone: 12 };
    expect(exchange(stash, { bone: 10 }, 'sinew')).toBe(2);
    expect(stash).toEqual({ bone: 2, sinew: 2 });
  });
  it('fear crystals can be given but never received', () => {
    expect(canReceive('core')).toBe(false);
    expect(exchangeQuote({ stone: 10 }, 'core').receive).toBe(0);
    const stash = { core: 1 };
    expect(exchange(stash, { core: 1 }, 'fang')).toBe(3);
  });
  it('does nothing when the stash lacks the materials or nothing is received', () => {
    const stash = { bone: 1 };
    expect(exchange(stash, { bone: 2 }, 'fang')).toBe(0);
    expect(exchange(stash, { bone: 1 }, 'core')).toBe(0);
    expect(exchange(stash, { bone: 1 }, 'stone')).toBe(0);
    expect(stash).toEqual({ bone: 1 });
  });
});

describe('material grades', () => {
  it('same weight, more value per grade', () => {
    expect(MATERIALS.bone3.weight).toBe(MATERIALS.bone.weight);
    expect(MATERIALS.bone2.value).toBe(5);
    expect(MATERIALS.bone3.value).toBe(12);
    expect(MATERIALS.iron2.name).toBe('괜찮은 쇳조각');
    expect(nextGrade('fang')).toBeNull();
  });
  it('drops by floor, elites one grade up', () => {
    const never = () => 0.99;
    expect(dropGrade(1, never)).toBe(1);
    expect(dropGrade(5, never)).toBe(2);
    expect(dropGrade(8, never)).toBe(3);
    expect(dropGrade(2, never, 1)).toBe(2);
    expect(dropGrade(9, never, 1)).toBe(3);
    expect(dropGrade(3, () => 0)).toBe(2); // 경계 층은 섞인다
    const bag = battleDrops('bone', 'hide', 5, 'combat', never);
    expect(Object.keys(bag).sort()).toEqual(['bone2', 'hide2']);
    expect(battleDrops('fang', 'hide', 1, 'combat', never).fang).toBe(1);
  });
  it('merge: 3 of a grade make 1 of the next', () => {
    const stash = { sinew: 7, sinew3: 0 };
    expect(mergeUp(stash, 'sinew')).toBe(true);
    expect(mergeUp(stash, 'sinew')).toBe(true);
    expect(mergeUp(stash, 'sinew')).toBe(false);
    expect(stash).toEqual({ sinew: 1, sinew2: 2, sinew3: 0 });
    expect(mergeUp({ bone3: 9 }, 'bone3')).toBe(false);
  });
  it('recipes need the grade of their rarity', () => {
    expect(recipeById('sword_c').cost).toEqual({ iron: 2, bone: 2 });
    expect(recipeById('sword_r').cost).toEqual({ iron2: 4, sinew2: 3, lens: 1 });
    expect(recipeById('spear_l').cost).toEqual({ sinew3: 6, core: 2, feather: 4 });
  });
});
