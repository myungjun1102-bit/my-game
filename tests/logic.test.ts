import { describe, expect, it } from 'vitest';
import { BALANCE } from '../src/balance';
import { autoBattle, canUse, damage, enemyStats, playTurn, startBattle } from '../src/logic/combat';
import { ITEM_TEMPLATES, makeItem, rollItemChoices } from '../src/logic/items';
import { makeRng } from '../src/logic/rng';
import { rollDoors } from '../src/logic/rooms';
import { ghostSilk, rollHiddenEntrance, equip, escapeReward, failReward, fallParams, newRun, playerStats, totalWeight, unequip } from '../src/logic/run';
import { buyUpgrade, defaultSave, loadSave, upgradeCost, writeSave } from '../src/logic/save';

const meta = () => defaultSave();

describe('combat', () => {
  it('damage is at least 1', () => {
    expect(damage(2, 10)).toBe(1);
    expect(damage(10, 0)).toBe(10);
    expect(damage(10, BALANCE.defenseHalf)).toBe(5);
  });

  it('a turn: player acts, then the enemy does what it announced', () => {
    const b = startBattle({ hp: 100, atk: 10, def: 0, speed: 1 }, 100, { hp: 100, atk: 10, def: 0, speed: 1 }, makeRng(1));
    b.intent = { kind: 'heavy', power: 18 };
    const log = playTurn(b, 'guard', makeRng(1));
    expect(log.map((l) => l.actor)).toEqual(['player', 'enemy']);
    expect(b.p.hp).toBe(100 - Math.round(18 * BALANCE.combat.playerGuardMult));
    expect(b.sp).toBe(BALANCE.combat.startSp + 1);
  });

  it('skill needs SP and ignores an enemy guard', () => {
    const b = startBattle({ hp: 100, atk: 10, def: 0, speed: 1 }, 100, { hp: 100, atk: 10, def: 0, speed: 1 }, makeRng(1));
    b.sp = 0;
    expect(canUse(b, 'skill')).toBe(false);
    expect(playTurn(b, 'skill', makeRng(1))).toEqual([]);
    b.sp = BALANCE.combat.skillCost;
    b.intent = { kind: 'guard', power: 0 };
    playTurn(b, 'skill', makeRng(1));
    expect(b.e.hp).toBe(100 - 10 * BALANCE.combat.skillMult);
  });

  it('enemies get stronger by floor, elites more', () => {
    expect(enemyStats(5).hp).toBeGreaterThan(enemyStats(1).hp);
    expect(enemyStats(5, 1.6).hp).toBeGreaterThan(enemyStats(5).hp);
  });

  it('a fresh player beats a floor-1 enemy', () => {
    const ps = playerStats(newRun(meta(), 1), meta());
    const rng = makeRng(2);
    expect(autoBattle(startBattle(ps, ps.hp, enemyStats(1), rng), rng).over).toBe('win');
  });
});

describe('items and weight', () => {
  it('heavier templates in a slot are stronger', () => {
    const swords = ITEM_TEMPLATES.filter((t) => t.slot === 'weapon').map((t) => makeItem(t, 1));
    const byWeight = [...swords].sort((a, b) => a.weight - b.weight);
    expect(byWeight.map((s) => s.atk)).toEqual([...byWeight.map((s) => s.atk)].sort((a, b) => a - b));
  });

  it('rolls distinct items', () => {
    const items = rollItemChoices(makeRng(3), 4, 3);
    expect(new Set(items.map((i) => i.name)).size).toBe(3);
  });

  it('equip replaces the same slot and raises hp; unequip clamps hp', () => {
    const m = meta();
    const run = newRun(m, 1);
    const armor = makeItem(ITEM_TEMPLATES.find((t) => t.name === '판금 갑옷')!, 1);
    equip(run, m, armor);
    expect(run.hp).toBe(BALANCE.player.hp + armor.hp);
    expect(totalWeight(run)).toBe(armor.weight);
    unequip(run, m, 'armor');
    expect(run.hp).toBe(BALANCE.player.hp);
  });

  it('gold adds weight', () => {
    const run = newRun(meta(), 1);
    run.gold = BALANCE.loot.goldPerWeight * 3;
    expect(totalWeight(run)).toBe(3);
  });

  it('heavier means faster fall and worse steering', () => {
    expect(fallParams(5, 0)).toEqual(fallParams(5, BALANCE.fall.canopyOptimalWeight));
    const light = fallParams(5, BALANCE.fall.canopyOptimalWeight);
    const heavy = fallParams(5, BALANCE.fall.canopyOptimalWeight + 4);
    expect(heavy.fallSpeed).toBeCloseTo(light.fallSpeed * 1.2);
    expect(heavy.steerFactor).toBeCloseTo(0.8);
    expect(heavy.fallSpeed).toBeGreaterThan(light.fallSpeed);
    expect(heavy.steerAccel).toBeLessThan(light.steerAccel);
  });

  it('rewards', () => {
    const run = newRun(meta(), 1);
    run.gold = 100;
    expect(failReward(run)).toBe(20);
    expect(escapeReward(run)).toBe(100);
  });
});

describe('deploy limit', () => {
  it('cannot open the canopy above 1.5x the optimal weight', async () => {
    const { canDeploy, maxDeployWeight } = await import('../src/logic/run');
    const run = newRun(meta(), 1);
    run.gold = BALANCE.loot.goldPerWeight * maxDeployWeight();
    expect(canDeploy(run)).toBe(true);
    run.gold += BALANCE.loot.goldPerWeight;
    expect(canDeploy(run)).toBe(false);
  });
});

describe('rooms', () => {
  it('boss floor has only the boss door', () => {
    expect(rollDoors(makeRng(1), BALANCE.bossFloor)).toEqual(['boss']);
  });

  it('floor 1 only has combat', () => {
    expect(rollDoors(makeRng(1), 1)).toEqual(['combat']);
  });

  it('doors are distinct and balcony is guaranteed after a drought', () => {
    for (let seed = 0; seed < 50; seed++) {
      const doors = rollDoors(makeRng(seed), 5, BALANCE.rooms.balconyGuaranteeEvery);
      expect(new Set(doors).size).toBe(doors.length);
      expect(doors).toContain('balcony');
    }
  });
});

describe('save', () => {
  it('round trips and buys upgrades', () => {
    const store = new Map<string, string>();
    const storage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    };
    const s = defaultSave();
    s.gold = upgradeCost('maxHp', 0);
    expect(buyUpgrade(s, 'maxHp')).toBe(true);
    expect(s.gold).toBe(0);
    expect(buyUpgrade(s, 'maxHp')).toBe(false);
    writeSave(s, storage);
    expect(loadSave(storage).upgrades.maxHp).toBe(1);
  });
});

describe('hidden room', () => {
  it('never appears below the minimum floor', () => {
    expect(rollHiddenEntrance(BALANCE.fall.hidden.minFloor - 1, () => 0)).toBeNull();
  });

  it('appears inside the configured progress range', () => {
    const at = rollHiddenEntrance(BALANCE.fall.hidden.minFloor, () => 0.99 * BALANCE.fall.hidden.chance);
    expect(at).not.toBeNull();
    expect(at!).toBeGreaterThanOrEqual(BALANCE.fall.hidden.minProgress);
    expect(at!).toBeLessThanOrEqual(BALANCE.fall.hidden.maxProgress);
  });

  it('ghost silk lowers weight but never below zero', () => {
    const m = meta();
    const run = newRun(m, 1);
    equip(run, m, ghostSilk(5));
    expect(totalWeight(run)).toBe(0);
    run.gold = BALANCE.loot.goldPerWeight * 10;
    expect(totalWeight(run)).toBe(10 + BALANCE.fall.hidden.silkWeight);
  });
});

describe('weather', () => {
  it('always rolls a known weather', async () => {
    const { rollWeather, WEATHERS } = await import('../src/logic/weather');
    const rng = makeRng(9);
    for (let i = 0; i < 50; i++) expect(WEATHERS[rollWeather(rng)]).toBeDefined();
  });

  it('heavier parachutes are pushed less by gusts, higher floors push more', async () => {
    const { gustAccel } = await import('../src/logic/weather');
    expect(gustAccel(5, 20)).toBeLessThan(gustAccel(5, 0));
    expect(gustAccel(9, 5)).toBeGreaterThan(gustAccel(3, 5));
  });
});
