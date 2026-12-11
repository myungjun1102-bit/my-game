import Phaser from 'phaser';
import { BALANCE, BuildingId, CanopyId } from '../balance';
import { newRun } from '../logic/run';
import { SLOT_LABEL, EquipSlot } from '../logic/items';
import { describeBag, MAT_IDS, MATERIALS } from '../logic/materials';
import { build, buildingCost, canBuild, defaultSave, loadoutItems, resetSave, totalUpgrades, unlockedCanopies } from '../logic/save';
import { saveMeta, state } from '../state';
import { button, COLORS, NUM_KEYS, text, W } from '../ui';

const BUILDINGS: { id: BuildingId; name: string; desc: (lv: number) => string }[] = [
  { id: 'apothecary', name: '약방', desc: (lv) => `최대 체력 +${BALANCE.town.apothecaryHp[lv] ?? BALANCE.town.apothecaryHp[2]}` },
  {
    id: 'smithy',
    name: '대장간',
    desc: (lv) => {
      const t = BALANCE.town;
      const n = Math.min(lv + 1, 3);
      return `${{ common: '일반', rare: '희귀', legend: '전설' }[t.smithyMaxRarity[n]]} 제작 · 강화 +${t.smithyMaxEnhance[n]}`;
    },
  },
  { id: 'workshop', name: '낙하산 공방', desc: (lv) => `${['튼튼한', '넓은', '날렵한'][Math.min(lv, 2)]} 낙하산 해금` },
  { id: 'watchtower', name: '망루', desc: (lv) => `층마다 탈출구 ${BALANCE.town.watchtowerReveal[Math.min(lv, 2)]}개 미리 표시` },
];

const VILLAGE = [
  '마을은 공포에 질려 문을 걸어 잠갔다.',
  '몇몇 집에 다시 불이 켜졌다.',
  '시장에 사람들이 조금씩 나오기 시작했다.',
  '아이들이 다시 골목에서 뛰논다.',
];

/** 마을: 건물을 짓고, 낙하산을 고르고, 탑에 들어간다 */
export class TownScene extends Phaser.Scene {
  constructor() {
    super('Town');
  }

  create() {
    this.input.keyboard?.removeAllListeners();
    const m = state.meta;

    text(this, W / 2, 34, 'LAST CANOPY', 38, COLORS.gold, 0.5);
    // 업그레이드 4개마다 마을 그림이 한 단계 살아난다 (지금은 문장으로)
    const stage = Math.min(3, Math.floor(totalUpgrades(m) / 4));
    text(this, W / 2, 72, `${VILLAGE[stage]} (마을 ${stage + 1}/4단계)`, 15, COLORS.text, 0.5);

    // 창고 재료
    const stash = MAT_IDS.filter((id) => m.materials[id]).map((id) => `${MATERIALS[id].name} ${m.materials[id]}`);
    text(this, 40, 96, '창고 재료 (마을 창고는 무게 제한 없음, 무게는 탑 안에서만)', 15, COLORS.gold);
    text(this, 40, 118, stash.length ? stash.join(' · ') : '없음 — 탑에서 재료를 들고 탈출해야 쌓인다', 12, COLORS.text).setWordWrapWidth(500);
    text(this, 40, 150, `도전 ${m.runs} · 탈출 ${m.escapes} · 근원 처치 ${m.cures} · 최고 ${m.bestFloor}층`, 12, COLORS.dim);

    text(this, 40, 176, '건물 (재료로 짓는다)', 15);
    BUILDINGS.forEach((b, i) => {
      const lv = m.buildings[b.id];
      const cost = buildingCost(lv);
      const label = cost === null ? `${b.name} ${lv}/3 · 완성` : `${b.name} ${lv}/3 → ${b.desc(lv)}\n${describeBag(cost, m.materials)}`;
      button(this, 280, 222 + i * 52, 480, 46, label, () => {
        if (build(m, b.id)) {
          saveMeta();
          this.scene.restart();
        }
      }, { key: NUM_KEYS[i], size: 12, enabled: canBuild(m, b.id) });
    });

    // 낙하산 고르기
    text(this, 560, 96, '들고 갈 낙하산', 15);
    const unlocked = unlockedCanopies(m);
    (Object.keys(BALANCE.canopies) as CanopyId[]).forEach((id, i) => {
      const c = BALANCE.canopies[id];
      const ok = unlocked.includes(id);
      const label = `${c.label}\n적정 ${c.optimal}kg · 내구 ${c.durability}${c.steer !== 1 ? ` · 조작 +${Math.round((c.steer - 1) * 100)}%` : ''}`;
      button(this, 640 + (i % 2) * 175, 140 + Math.floor(i / 2) * 58, 165, 50, ok ? label : `${c.label}\n(공방에서 해금)`, () => {
        m.canopy = id;
        saveMeta();
        this.scene.restart();
      }, { size: 12, enabled: ok, selected: m.canopy === id });
    });

    // 들고 갈 장비
    const gear = loadoutItems(m);
    const gw = Object.values(gear).reduce((s, it) => s + (it?.weight ?? 0), 0);
    text(this, 560, 262, `들고 갈 장비 (${gw}kg)`, 15);
    text(
      this,
      560,
      284,
      (['weapon', 'armor', 'charm1', 'charm2'] as EquipSlot[]).map((sl) => `${SLOT_LABEL[sl]}: ${gear[sl]?.name ?? '없음'}`).join('\n'),
      12,
      COLORS.text,
    );

    // 시작 층: 계단으로 올라가 본 층까지 아무 데서나
    const sf = Math.min(m.startFloor, m.unlockedFloor);
    const setStart = (v: number) => {
      m.startFloor = Phaser.Math.Clamp(v, 1, m.unlockedFloor);
      saveMeta();
      this.scene.restart();
    };
    text(this, 830, 338, `시작 층 ${sf}층 (최대 ${m.unlockedFloor}층)`, 14, COLORS.text, 0.5);
    button(this, 760, 362, 44, 28, '◀', () => setStart(sf - 1), { key: 'Q', size: 12, enabled: sf > 1 });
    button(this, 900, 362, 44, 28, '▶', () => setStart(sf + 1), { key: 'E', size: 12, enabled: sf < m.unlockedFloor });
    button(this, 830, 420, 200, 64, '탑에 오르기', () => {
      state.run = newRun(m, (Date.now() & 0x7fffffff) >>> 0);
      saveMeta();
      this.scene.start('Floor');
    }, { key: 'SPACE', size: 20, color: 0x3a2f1f });
    button(this, 640, 375, 150, 30, '대장간 (제작·강화)', () => this.scene.start('Smithy'), { key: 'F', size: 12, color: 0x3a2a1a });
    button(this, 640, 411, 150, 30, '재료 교환소', () => this.scene.start('Exchange'), { key: 'X', size: 13, color: 0x2a2f3a });
    button(this, 640, 447, 150, 30, '도감', () => this.scene.start('Bestiary'), { key: 'B', size: 13 });

    text(
      this,
      W / 2,
      488,
      '몬스터는 재료만 떨어뜨린다 (어느 부위로 쓰러뜨렸는지에 따라 다름). 재료와 레시피 두루마리는 탈출해야 마을로 온다.\n죽거나 추락하면 재료와 두루마리를 잃지만 장비는 남는다. 무거우면 전투 게이지가 느려지고 빨리 떨어진다.',
      13,
      COLORS.dim,
      0.5,
    ).setAlign('center');

    button(this, W - 60, 520, 100, 26, '기록 초기화', () => {
      resetSave();
      state.meta = defaultSave();
      this.scene.restart();
    }, { size: 11 });
  }
}
