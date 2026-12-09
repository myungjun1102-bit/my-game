import { it } from 'vitest';
import { BALANCE } from '../src/balance';
import { enemyStats, makeFighter, simulateCombat } from '../src/logic/combat';
import { ITEM_TEMPLATES, makeItem } from '../src/logic/items';
import { equip, newRun, playerStats } from '../src/logic/run';
import { defaultSave } from '../src/logic/save';

/**
 * 밸런스 확인용: "층마다 장비를 하나씩 바꿨다면" 각 층 일반 적을 이기는지와 남는 체력을 표로 찍는다.
 * npm run sim
 */
it('prints a rough difficulty curve', () => {
  const rows: string[] = [];
  for (const build of ['light', 'heavy'] as const) {
    const meta = defaultSave();
    const run = newRun(meta, 1);
    const names = build === 'light' ? ['단검', '가죽 갑옷', '깃털 부적'] : ['대검', '판금 갑옷', '철 방패'];
    for (let f = 1; f <= BALANCE.floors; f++) {
      const ps = playerStats(run, meta);
      const res = simulateCombat(makeFighter(ps, ps.hp), makeFighter(enemyStats(f, f === 10 ? BALANCE.rooms.bossMult : 1)));
      const p = makeFighter(ps, ps.hp);
      simulateCombat(p, makeFighter(enemyStats(f, f === 10 ? BALANCE.rooms.bossMult : 1)));
      rows.push(`${build} ${f}층: ${res.win ? '승' : '패'} ${res.seconds.toFixed(1)}s 남은 체력 ${Math.round(p.hp)}/${ps.hp}`);
      const t = ITEM_TEMPLATES.find((x) => x.name === names[(f - 1) % 3])!;
      equip(run, meta, makeItem(t, f));
    }
  }
  console.log(rows.join('\n'));
});
