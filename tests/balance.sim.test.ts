import { it } from 'vitest';
import { BALANCE } from '../src/balance';
import { autoBattle, startBattle } from '../src/logic/combat';
import { craft, Rarity, recipeById } from '../src/logic/items';
import { BOSSES, MONSTERS } from '../src/logic/monsters';
import { makeRng } from '../src/logic/rng';
import { gaugeMult, newRun, playerStats, skillsOf, totalWeight } from '../src/logic/run';
import { defaultSave } from '../src/logic/save';

/**
 * 밸런스 확인용: 층마다 (그 층에 맞는 등급의 검 + 갑옷을 들었다고 치고) 각 몬스터와 싸운 결과.
 * 간단한 AI (약점을 앎, 패링 성공률 0% / 50%). npm run sim
 */
it('prints a rough difficulty curve', () => {
  const rows: string[] = [];
  for (let f = 1; f <= BALANCE.floors; f += f < 4 ? 2 : f < 8 ? 1 : 2) {
    const meta = defaultSave();
    const run = newRun(meta, 1);
    const rarity: Rarity = f < 4 ? 'common' : f < 7 ? 'rare' : 'legend';
    const short = { common: 'c', rare: 'r', legend: 'l' }[rarity];
    run.equipment = { weapon: craft(recipeById(`sword_${short}`)), armor: craft(recipeById(`armor_${short}`)) };
    const ps = playerStats(run, meta);
    const foes = [...MONSTERS.filter((m) => f >= m.minFloor), ...(BOSSES[f] ? [BOSSES[f]] : [])];
    const cells = foes.map((m) => {
      const res = [0, 0.5].map((parry) => {
        const ctx = { rng: makeRng(f * 31), fear: 0, known: {}, gaugeMult: gaugeMult(totalWeight(run)) };
        const b = autoBattle(startBattle(ps, ps.hp, m, f, false, skillsOf(run), ctx), skillsOf(run), ctx, parry);
        return `${b.over === 'win' ? '승' : '패'}${Math.round(b.time)}초/${Math.round(b.p.hp)}`;
      });
      return `${m.name} ${res.join(' ')}`;
    });
    rows.push(`${f}층 (${rarity}): ${cells.join(' | ')}`);
  }
  console.log(rows.join('\n'));
});
