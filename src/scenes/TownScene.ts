import Phaser from 'phaser';
import { BALANCE, BuildingId, CanopyId } from '../balance';
import { newRun } from '../logic/run';
import { build, buildingCost, canBuild, defaultSave, resetSave, totalUpgrades, unlockedCanopies } from '../logic/save';
import { saveMeta, state } from '../state';
import { button, COLORS, NUM_KEYS, text, W } from '../ui';

const BUILDINGS: { id: BuildingId; name: string; desc: (lv: number) => string }[] = [
  { id: 'apothecary', name: '약방', desc: (lv) => `최대 체력 +${BALANCE.town.apothecaryHp[lv] ?? BALANCE.town.apothecaryHp[2]}` },
  { id: 'smithy', name: '대장간', desc: (lv) => `시작 무기: ${{ common: '일반', rare: '희귀', legend: '전설' }[BALANCE.town.smithyStartWeapon[Math.min(lv + 1, 3)]]} 검` },
  { id: 'workshop', name: '낙하산 공방', desc: (lv) => `${['튼튼한', '넓은', '날렵한'][Math.min(lv, 2)]} 낙하산 해금` },
  { id: 'watchtower', name: '망루', desc: (lv) => (lv >= 2 ? '가짜 창문까지 표시' : `층마다 탈출구 ${BALANCE.town.watchtowerReveal[lv]}개 미리 표시`) },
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

    text(this, 40, 100, `금화 ${m.gold}`, 22, COLORS.gold);
    text(this, 40, 130, `도전 ${m.runs} · 탈출 ${m.escapes} · 치료제 ${m.cures} · 최고 ${m.bestFloor}층`, 13, COLORS.dim);

    text(this, 40, 162, '건물 (단계별 100 / 250 / 500금화)', 16);
    BUILDINGS.forEach((b, i) => {
      const lv = m.buildings[b.id];
      const cost = buildingCost(lv);
      const label = cost === null ? `${b.name} ${lv}/3 · 완성` : `${b.name} ${lv}/3 → ${b.desc(lv)} · ${cost}금화`;
      button(this, 280, 200 + i * 46, 480, 38, label, () => {
        if (build(m, b.id)) {
          saveMeta();
          this.scene.restart();
        }
      }, { key: NUM_KEYS[i], size: 13, enabled: canBuild(m, b.id) });
    });

    // 낙하산 고르기
    text(this, 560, 100, '들고 갈 낙하산', 16);
    const unlocked = unlockedCanopies(m);
    (Object.keys(BALANCE.canopies) as CanopyId[]).forEach((id, i) => {
      const c = BALANCE.canopies[id];
      const ok = unlocked.includes(id);
      const label = `${c.label}\n적정 ${c.optimal}kg · 내구 ${c.durability}${c.steer !== 1 ? ` · 조작 +${Math.round((c.steer - 1) * 100)}%` : ''}`;
      button(this, 640 + (i % 2) * 175, 150 + Math.floor(i / 2) * 62, 165, 54, ok ? label : `${c.label}\n(공방에서 해금)`, () => {
        m.canopy = id;
        saveMeta();
        this.scene.restart();
      }, { size: 12, enabled: ok, selected: m.canopy === id });
    });

    if (m.storage) text(this, 560, 290, `창고: ${m.storage.name} (다음 판 시작 장비)`, 14, COLORS.good);

    button(this, 815, 380, 230, 70, '탑에 오르기', () => {
      state.run = newRun(m, (Date.now() & 0x7fffffff) >>> 0);
      saveMeta();
      this.scene.start('Floor');
    }, { key: 'SPACE', size: 20, color: 0x3a2f1f });
    button(this, 600, 380, 170, 50, '도감', () => this.scene.start('Bestiary'), { key: 'B', size: 16 });

    text(
      this,
      W / 2,
      470,
      '층을 걸으며 방에 들어가고, 숨은 창문·발코니·벽 틈을 찾아 뛰어내려 탈출한다. 계단을 오를수록 공포가 쌓인다.\n죽거나 추락하면 금화 20%와 장비 1개만 남는다. 적정 무게를 넘으면 빨리 떨어지고, 무거우면 전투에서 느려진다.',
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
