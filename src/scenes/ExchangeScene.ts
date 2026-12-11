import Phaser from 'phaser';
import { BALANCE } from '../balance';
import { Bag, canReceive, describeBag, exchange, exchangeQuote, MAT_IDS, MatId, MATERIALS, mergeUp, nextGrade } from '../logic/materials';

const ROWS = 10;
import { saveMeta, state } from '../state';
import { button, COLORS, text, W } from '../ui';

/**
 * 마을 재료 교환소: 창고 재료를 내고, 낸 가치의 60%만큼 원하는 재료를 받는다 (내림).
 * 공포 결정은 낼 수만 있고 받을 수 없다 (정예·보스를 잡을 이유).
 */
export class ExchangeScene extends Phaser.Scene {
  private give: Bag = {};
  private want: MatId | null = null;
  private note = '';
  private page = 0;

  constructor() {
    super('Exchange');
  }

  create() {
    this.input.keyboard?.removeAllListeners();
    const m = state.meta;
    const rate = Math.round(BALANCE.exchange.rate * 100);
    text(this, W / 2, 26, '재료 교환소', 24, COLORS.gold, 0.5);
    text(this, W / 2, 54, `낸 재료 가치의 ${rate}%만큼 원하는 재료를 받는다 (남는 가치는 버려짐). 공포 결정은 받을 수 없다.`, 13, COLORS.dim, 0.5);
    if (this.note) text(this, W / 2, 74, this.note, 14, COLORS.good, 0.5);

    // 왼쪽: 창고에 있는 재료 (- + 로 낼 개수, 합치기 = 3개 → 한 등급 위 1개)
    const owned = MAT_IDS.filter((id) => (m.materials[id] ?? 0) > 0);
    const pages = Math.max(1, Math.ceil(owned.length / ROWS));
    this.page = Math.min(this.page, pages - 1);
    text(this, 30, 96, `창고 재료 (창고 / 낼 개수) · 합치기: 같은 재료 ${BALANCE.grade.mergeCount}개 → 한 등급 위 1개`, 13);
    if (!owned.length) text(this, 30, 130, '창고에 재료가 없다', 13, COLORS.dim);
    owned.slice(this.page * ROWS, (this.page + 1) * ROWS).forEach((id, i) => {
      const mat = MATERIALS[id];
      const have = m.materials[id] ?? 0;
      const g = this.give[id] ?? 0;
      const y = 130 + i * 31;
      text(this, 30, y - 9, `${mat.name} (${mat.value})`, 12, COLORS.text);
      text(this, 200, y - 9, `${have}`, 12, COLORS.dim);
      const set = (v: number) => {
        this.give[id] = Phaser.Math.Clamp(v, 0, have);
        if (!this.give[id]) delete this.give[id];
        this.note = '';
        this.scene.restart();
      };
      button(this, 250, y, 28, 24, '−', () => set(g - 1), { size: 13, enabled: g > 0 });
      text(this, 286, y - 9, `${g}`, 13, g ? COLORS.gold : COLORS.dim, 0.5);
      button(this, 322, y, 28, 24, '+', () => set(g + 1), { size: 13, enabled: g < have });
      button(this, 370, y, 44, 24, '전부', () => set(have), { size: 11, enabled: g < have });
      const up = nextGrade(id);
      if (up) {
        const free = have - g;
        button(this, 444, y, 52, 24, '합치기', () => {
          if (mergeUp(m.materials, id)) {
            this.note = `${mat.name} ${BALANCE.grade.mergeCount}개 → ${MATERIALS[up].name} 1개`;
            saveMeta();
            this.scene.restart();
          }
        }, { size: 11, enabled: free >= BALANCE.grade.mergeCount, color: 0x2a3a2a });
      }
    });
    if (pages > 1) {
      button(this, 250, 130 + ROWS * 31, 120, 24, `재료 ${this.page + 1}/${pages} ▶`, () => {
        this.page = (this.page + 1) % pages;
        this.scene.restart();
      }, { size: 11 });
    }

    // 오른쪽: 받을 재료 (두 줄)
    text(this, 530, 96, '받을 재료', 13);
    const receivable = MAT_IDS.filter(canReceive);
    receivable.forEach((id, i) => {
      const x = 625 + (i % 2) * 200;
      const y = 130 + Math.floor(i / 2) * 31;
      const q = exchangeQuote(this.give, id);
      const label = `${MATERIALS[id].name}${this.give[id] ? ' (내는 중)' : bagHasValue(this.give) ? ` → ${q.receive}` : ''}`;
      button(this, x, y, 192, 26, label, () => {
        this.want = id;
        this.note = '';
        this.scene.restart();
      }, { size: 11, enabled: !this.give[id], selected: this.want === id });
    });
    text(this, 725, 130 + Math.ceil(receivable.length / 2) * 31 - 8, '공포 결정은 받을 수 없다 (낼 수만 있음)', 11, COLORS.dim, 0.5);

    // 견적 + 교환
    const q = this.want ? exchangeQuote(this.give, this.want) : null;
    const summary = !bagHasValue(this.give)
      ? '왼쪽에서 낼 재료를 고르세요'
      : !this.want
        ? `내는 가치 ${q?.value ?? exchangeQuote(this.give, 'bone').value} — 오른쪽에서 받을 재료를 고르세요`
        : `${describeBag(this.give)}  →  ${MATERIALS[this.want].name} ${q!.receive}개${q!.waste ? `  (버려지는 가치 ${q!.waste})` : ''}`;
    text(this, W / 2, 462, summary, 14, COLORS.text, 0.5);
    button(this, 600, 500, 140, 36, '교환하기', () => {
      const got = exchange(m.materials, this.give, this.want!);
      if (got) {
        this.note = `${MATERIALS[this.want!].name} ${got}개를 받았다`;
        this.give = {};
        saveMeta();
        this.scene.restart();
      }
    }, { key: 'SPACE', size: 15, enabled: !!q && q.receive > 0, color: 0x3a2f1f });
    button(this, 760, 500, 110, 36, '비우기', () => {
      this.give = {};
      this.note = '';
      this.scene.restart();
    }, { size: 13, enabled: bagHasValue(this.give) });
    button(this, 80, 500, 120, 36, '마을로', () => {
      this.give = {};
      this.note = '';
      this.scene.start('Town');
    }, { key: 'ESC', size: 14 });
  }
}

function bagHasValue(b: Bag): boolean {
  return MAT_IDS.some((id) => (b[id] ?? 0) > 0);
}
