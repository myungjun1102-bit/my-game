import { it } from 'vitest';
import { BALANCE } from '../src/balance';
import { autoBattle, startBattle } from '../src/logic/combat';
import { makeArmor, makeWeapon, Rarity, WEAPONS } from '../src/logic/items';
import { BOSSES, MONSTERS } from '../src/logic/monsters';
import { makeRng } from '../src/logic/rng';
import { equip, newRun, playerStats, skillsOf } from '../src/logic/run';
import { defaultSave } from '../src/logic/save';

/**
 * 밸런스 확인용: 층마다 (그 층에 맞는 등급의 검 + 갑옷을 들었다고 치고) 각 몬스터와 싸운 결과.
 * 간단한 AI(약점을 아는 상태로 첫 공격 기술만 씀)라 실제보다 쉽게 나온다. npm run sim
 */
it('prints a rough difficulty curve', () => {
  const rows: string[] = [];
  for (let f = 1; f <= BALANCE.floors; f += f < 10 ? 3 : 5) {
    const meta = defaultSave();
    const run = newRun(meta, 1);
    const rarity: Rarity = f < 7 ? 'common' : f < 14 ? 'rare' : 'legend';
    equip(run, meta, makeWeapon(WEAPONS[1], rarity));
    equip(run, meta, makeArmor(rarity));
    const ps = playerStats(run, meta);
    const foes = [...MONSTERS.filter((m) => f >= m.minFloor), ...(BOSSES[f] ? [BOSSES[f]] : [])];
    const cells = foes.map((m) => {
      const rng = makeRng(f * 31);
      const b = autoBattle(startBattle(ps, ps.hp, m, f, false, skillsOf(run), rng), skillsOf(run), { rng, fear: 0, known: {} });
      return `${m.name} ${b.over === 'win' ? '승' : '패'}${b.turn}턴 남은${Math.round(b.p.hp)}`;
    });
    rows.push(`${f}층 (${rarity}): ${cells.join(' | ')}`);
  }
  console.log(rows.join('\n'));
});
