import Phaser from 'phaser';
import { BALANCE } from '../balance';
import { Bag, canReceive, describeBag, exchange, exchangeQuote, MAT_IDS, MatId, MATERIALS } from '../logic/materials';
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

  constructor() {
    super('Exchange');
  }

  create() {
    this.input.keyboard?.removeAllListeners();
    const m = state.meta;
    const rate = Math.round(BALANCE.exchange.rate * 100);
    text(this, W / 2, 26, '재료 교환소', 24, COLORS.gold, 0.5);
    text(this, W / 2, 54, `낸 재료 가치의 ${rate}%만큼 원하는 재료를 받는다 (남는 가치는 버려짐). 공포 결정은 받을 수 없다.`, 13, COLORS.dim, 0.5);
    if (this.note) text(this, W / 2, 78, this.note, 14, COLORS.good, 0.5);

    // 왼쪽: 낼 재료 (창고 개수, - +)
    text(this, 40, 100, '낼 재료  (창고 / 낼 개수)', 14);
    MAT_IDS.forEach((id, i) => {
      const mat = MATERIALS[id];
      const have = m.materials[id] ?? 0;
      const g = this.give[id] ?? 0;
      const y = 136 + i * 32;
      text(this, 40, y - 9, `${mat.name} (가치 ${mat.value})`, 13, have ? COLORS.text : COLORS.dim);
      text(this, 230, y - 9, `${have}`, 13, COLORS.dim);
      const set = (v: number) => {
        this.give[id] = Phaser.Math.Clamp(v, 0, have);
        if (!this.give[id]) delete this.give[id];
        this.note = '';
        this.scene.restart();
      };
      button(this, 290, y, 30, 26, '−', () => set(g - 1), { size: 14, enabled: g > 0 });
      text(this, 330, y - 9, `${g}`, 14, g ? COLORS.gold : COLORS.dim, 0.5);
      button(this, 370, y, 30, 26, '+', () => set(g + 1), { size: 14, enabled: g < have });
      button(this, 420, y, 46, 26, '전부', () => set(have), { size: 11, enabled: have > 0 && g < have });
    });

    // 오른쪽: 받을 재료
    text(this, 520, 100, '받을 재료', 14);
    MAT_IDS.forEach((id, i) => {
      const ok = canReceive(id);
      const y = 136 + i * 32;
      const q = exchangeQuote(this.give, id);
      const label = ok ? `${MATERIALS[id].name}${this.give[id] ? '  (내는 중)' : bagHasValue(this.give) ? `  → ${q.receive}개` : ''}` : `${MATERIALS[id].name}  (받을 수 없음)`;
      button(this, 660, y, 260, 26, label, () => {
        this.want = id;
        this.note = '';
        this.scene.restart();
      }, { size: 12, enabled: ok && !this.give[id], selected: this.want === id });
    });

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
