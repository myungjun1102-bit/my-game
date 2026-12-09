import { it } from 'vitest';
import { BALANCE } from '../src/balance';
import { autoBattle, enemyStats, startBattle } from '../src/logic/combat';
import { ITEM_TEMPLATES, makeItem } from '../src/logic/items';
import { makeRng } from '../src/logic/rng';
import { equip, newRun, playerStats } from '../src/logic/run';
import { defaultSave } from '../src/logic/save';

/**
 * 밸런스 확인용: "층마다 장비를 하나씩 바꿨다면" 각 층 일반 적과의 턴제 전투 결과를 표로 찍는다.
 * 간단한 AI(강공격엔 방어, 기력 모이면 강타)로 돌린 결과라 실제 플레이와는 다를 수 있다.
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
      const rng = makeRng(f * 13);
      const b = autoBattle(startBattle(ps, ps.hp, enemyStats(f, f === BALANCE.bossFloor ? BALANCE.rooms.bossMult : 1), rng), rng);
      rows.push(`${build} ${f}층: ${b.over === 'win' ? '승' : '패'} ${b.turn}턴 남은 체력 ${Math.round(b.p.hp)}/${ps.hp}`);
      const t = ITEM_TEMPLATES.find((x) => x.name === names[(f - 1) % 3])!;
      equip(run, meta, makeItem(t, f));
    }
  }
  console.log(rows.join('\n'));
});
