import { describe, expect, it } from 'vitest';
import { BALANCE } from '../src/balance';
import { aimWobbleChance, autoBattle, canUseSkill, playRound, startBattle } from '../src/logic/combat';
import { applyWatchtower, generateFloor, shownDoorKind, visionRadius } from '../src/logic/floor';
import { makeArmor, makeWeapon, rollItemChoices, WEAPONS } from '../src/logic/items';
import { BOSSES, MONSTERS, enemyBaseStats } from '../src/logic/monsters';
import { makeRng } from '../src/logic/rng';
import {
  addFear,
  canDeploy,
  equip,
  escapeReward,
  failReward,
  fallParams,
  ghostSilk,
  maxDeployWeight,
  newRun,
  playerStats,
  rollHiddenEntrance,
  skillsOf,
  totalWeight,
} from '../src/logic/run';
import { build, defaultSave, loadSave, unlockedCanopies, writeSave } from '../src/logic/save';
import { gustAccel, rollWeather, WEATHERS } from '../src/logic/weather';

const meta = () => defaultSave();
const rat = MONSTERS.find((m) => m.id === 'rat')!;
const soldier = MONSTERS.find((m) => m.id === 'soldier')!;

describe('player', () => {
  it('starts with the design-doc stats', () => {
    const m = meta();
    const s = playerStats(newRun(m, 1), m);
    // 시작 무기: 일반 검 (공격 +5, 4kg)
    expect(s).toEqual({ hp: 100, atk: 15, def: 0, speed: 10 });
  });

  it('loses 1 speed per 5 kg', () => {
    const m = meta();
    const run = newRun(m, 1);
    equip(run, m, makeArmor('legend')); // 10kg + 검 4kg
    expect(playerStats(run, m).speed).toBe(8);
  });

  it('skills come from gear: weapon 2, charms 1 each, punch when unarmed', () => {
    const m = meta();
    const run = newRun(m, 1);
    delete run.equipment.weapon;
    expect(skillsOf(run)).toEqual(['punch']);
    equip(run, m, makeWeapon(WEAPONS[1], 'common'));
    expect(skillsOf(run)).toEqual(['slash', 'thrust']);
  });

  it('gold weighs 1 kg per 50 and ghost silk lightens', () => {
    const m = meta();
    const run = newRun(m, 1);
    delete run.equipment.weapon;
    run.gold = 500;
    expect(totalWeight(run)).toBe(10);
    equip(run, m, ghostSilk(3));
    expect(totalWeight(run)).toBe(10 + BALANCE.fall.hidden.silkWeight);
  });

  it('stores one item from a failed run for the next start', () => {
    const m = meta();
    m.storage = makeArmor('rare');
    const run = newRun(m, 1);
    expect(run.equipment.armor?.def).toBe(5);
    expect(m.storage).toBeNull();
  });

  it('fear is clamped 0..10', () => {
    const run = newRun(meta(), 1);
    addFear(run, 50);
    expect(run.fear).toBe(10);
    addFear(run, -50);
    expect(run.fear).toBe(0);
  });
});

describe('battle', () => {
  const ps = { hp: 100, atk: 10, def: 0, speed: 10 };

  it('hitting the weak part deals double and records it', () => {
    const b = startBattle(ps, 100, rat, 1, false, ['slash'], makeRng(1));
    b.intent = 'attack';
    const hp0 = b.e.hp;
    const res = playRound(b, { type: 'skill', skill: 'punch', part: 'head' }, { rng: () => 0.99, fear: 0, known: {} });
    expect(hp0 - b.e.hp).toBe(Math.round(10 * 0.6 * 2));
    expect(res.discovered).toEqual([{ part: 'head', reaction: 'weak' }]);
    expect(res.fearDelta).toBe(-BALANCE.fear.weakHitReduce);
  });

  it('faster side acts first', () => {
    const b = startBattle({ ...ps, speed: 5 }, 100, rat, 1, false, [], makeRng(1));
    b.intent = 'attack';
    const res = playRound(b, { type: 'skill', skill: 'punch', part: 'body' }, { rng: () => 0.99, fear: 0, known: {} });
    expect(res.playerFirst).toBe(false);
    expect(res.logs[0].actor).toBe('enemy');
  });

  it('tear intent costs canopy durability', () => {
    const b = startBattle(ps, 100, rat, 1, false, [], makeRng(1));
    b.intent = 'tear';
    const res = playRound(b, { type: 'skill', skill: 'punch', part: 'body' }, { rng: () => 0.99, fear: 0, known: {} });
    expect(res.canopyDelta).toBe(-1);
  });

  it('fear attacks are halved against monsters whose weakness is known', () => {
    const b = startBattle(ps, 100, soldier, 1, false, [], makeRng(1));
    b.intent = 'fear';
    const res = playRound(b, { type: 'skill', skill: 'punch', part: 'body' }, { rng: () => 0.99, fear: 0, known: { arm: 'weak' } });
    expect(res.fearDelta).toBe(Math.ceil(BALANCE.combat.fearAttackGain / 2));
  });

  it('cooldowns and per-battle uses', () => {
    const b = startBattle(ps, 100, soldier, 1, false, ['thrust', 'potion'], makeRng(1));
    b.intent = 'attack';
    playRound(b, { type: 'skill', skill: 'thrust', part: 'body' }, { rng: () => 0.99, fear: 0, known: {} });
    expect(canUseSkill(b, 'thrust')).toBe(false);
    playRound(b, { type: 'skill', skill: 'potion' }, { rng: () => 0.99, fear: 0, known: {} });
    expect(canUseSkill(b, 'potion')).toBe(false);
  });

  it('fear makes aim wobble', () => {
    expect(aimWobbleChance(0)).toBe(0);
    expect(aimWobbleChance(10)).toBeGreaterThan(0.4);
  });

  it('enemy stats follow the doc curve', () => {
    expect(enemyBaseStats(1, { ...rat, hpMult: 1, atkMult: 1 }, false)).toMatchObject({ hp: BALANCE.enemy.hpBase, atk: BALANCE.enemy.atkBase });
    expect(enemyBaseStats(20, { ...rat, hpMult: 1, atkMult: 1 }, false).hp).toBeGreaterThan(400);
  });

  it('a fresh hero with a sword beats a floor-1 rat', () => {
    const m = meta();
    const run = newRun(m, 1);
    equip(run, m, makeWeapon(WEAPONS[1], 'common'));
    const rng = makeRng(4);
    const b = startBattle(playerStats(run, m), run.hp, rat, 1, false, skillsOf(run), rng);
    expect(autoBattle(b, skillsOf(run), { rng, fear: 0, known: {} }).over).toBe('win');
  });

  it('every monster has exactly one weak part', () => {
    for (const mo of [...MONSTERS, ...Object.values(BOSSES)]) {
      expect(mo.parts.filter((p) => p.reaction === 'weak')).toHaveLength(1);
    }
  });
});

describe('floor map', () => {
  it('has 3-4 rooms, stairs at the end, and at most 2 exits', () => {
    for (let s = 0; s < 30; s++) {
      const m = generateFloor(s, 3, 0);
      expect(m.doors.length).toBeGreaterThanOrEqual(3);
      expect(m.doors.length).toBeLessThanOrEqual(4);
      expect(m.exits.length).toBeLessThanOrEqual(2);
      expect(m.stairsX).toBeGreaterThan(Math.max(...m.doors.map((d) => d.x)));
    }
  });

  it('guarantees an exit after two floors without one', () => {
    for (let s = 0; s < 30; s++) expect(generateFloor(s, 5, 2).exits.length).toBeGreaterThan(0);
  });

  it('boss floors have a boss door and no exits', () => {
    const m = generateFloor(1, 10, 5);
    expect(m.doors.some((d) => d.kind === 'boss')).toBe(true);
    expect(m.exits).toHaveLength(0);
    expect(m.bossFloor).toBe(true);
  });

  it('watchtower reveals exits; fear shrinks vision and shuffles door signs', () => {
    const m = generateFloor(7, 4, 2);
    applyWatchtower(m, 1);
    expect(m.exits[0].revealed).toBe(true);
    expect(visionRadius(10)).toBeLessThan(visionRadius(0));
    const calm = m.doors.map((_, i) => shownDoorKind(m, i, 0));
    expect(calm).toEqual(m.doors.map((d) => d.kind));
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
    delete run.equipment.weapon;
    run.gold = 50 * maxDeployWeight();
    expect(canDeploy(run)).toBe(true);
    run.gold += 50;
    expect(canDeploy(run)).toBe(false);
  });

  it('fear makes the fall wobble', () => {
    expect(fallParams(5, 0, 'basic', 0).wobble).toBe(0);
    expect(fallParams(5, 0, 'basic', 8).wobble).toBeGreaterThan(0);
  });

  it('rewards', () => {
    const run = newRun(meta(), 1);
    delete run.equipment.weapon;
    run.gold = 100;
    expect(failReward(run)).toBe(20);
    expect(escapeReward(run)).toBe(100);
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
  it('buildings cost 100/250/500 and unlock canopies', () => {
    const s = defaultSave();
    s.gold = 350;
    expect(build(s, 'workshop')).toBe(true);
    expect(build(s, 'workshop')).toBe(true);
    expect(build(s, 'workshop')).toBe(false);
    expect(s.gold).toBe(0);
    expect(unlockedCanopies(s)).toEqual(['basic', 'sturdy', 'wide']);
  });

  it('round trips', () => {
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    const s = defaultSave();
    s.bestiary.rat = { parts: { head: 'weak' }, kills: 2 };
    writeSave(s, storage);
    expect(loadSave(storage).bestiary.rat.kills).toBe(2);
  });

  it('item choices are distinct', () => {
    const items = rollItemChoices(makeRng(3), 4, 3);
    expect(new Set(items.map((i) => i.name)).size).toBe(items.length);
  });
});
