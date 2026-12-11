import Phaser from 'phaser';
import { BALANCE } from '../balance';
import { describeItem, enhanceCost, EquipSlot, recipeById, recipeName, RECIPES, RARITY_COLOR, SLOT_LABEL } from '../logic/items';
import { bagWeight, describeBag, hasAll, MAT_IDS, MATERIALS } from '../logic/materials';
import { canCraftRarity, craftItem, enhanceItem, maxEnhance, toggleEquip } from '../logic/save';
import { saveMeta, state } from '../state';
import { button, COLORS, text, W } from '../ui';

const ROWS = 8;

/** 마을 대장간: 레시피로 장비를 만들고, 재료로 강화하고, 들고 갈 장비를 고른다 */
export class SmithyScene extends Phaser.Scene {
  private recipePage = 0;
  private invPage = 0;
  private note = '';

  constructor() {
    super('Smithy');
  }

  create() {
    this.input.keyboard?.removeAllListeners();
    const m = state.meta;
    const lv = m.buildings.smithy;
    const t = BALANCE.town;

    text(this, W / 2, 26, `대장간 ${lv}단계`, 24, COLORS.gold, 0.5);
    text(this, W / 2, 52, `만들 수 있는 등급: ${{ common: '일반', rare: '희귀', legend: '전설' }[t.smithyMaxRarity[lv]]}까지 · 강화 최대 +${maxEnhance(m)}`, 13, COLORS.dim, 0.5);
    const stash = MAT_IDS.filter((id) => m.materials[id]).map((id) => `${MATERIALS[id].name} ${m.materials[id]}`);
    text(this, W / 2, 76, `창고: ${stash.length ? stash.join(' · ') : '재료 없음'} (${bagWeight(m.materials).toFixed(1)}kg)`, 12, COLORS.text, 0.5).setWordWrapWidth(900).setAlign('center');
    if (this.note) text(this, W / 2, 100, this.note, 14, COLORS.good, 0.5);

    // 왼쪽: 레시피
    const known = RECIPES.filter((r) => m.recipes.includes(r.id));
    const unknownCount = RECIPES.length - known.length;
    text(this, 30, 116, `레시피 ${known.length}/${RECIPES.length} (나머지 ${unknownCount}개는 탑에서 두루마리로)`, 14);
    const rp = known.slice(this.recipePage * ROWS, (this.recipePage + 1) * ROWS);
    rp.forEach((r, i) => {
      const okRarity = canCraftRarity(m, r.rarity);
      const can = okRarity && hasAll(m.materials, r.cost);
      const label = `${recipeName(r)}  →  ${okRarity ? describeBag(r.cost, m.materials) : '대장간 단계가 모자람'}`;
      button(this, 240, 152 + i * 38, 420, 32, label, () => {
        const it = craftItem(m, r.id);
        if (it) {
          this.note = `${it.name}을(를) 만들었다! (오른쪽에서 장착)`;
          saveMeta();
          this.scene.restart();
        }
      }, { size: 12, enabled: can, color: RARITY_COLOR[r.rarity] });
    });
    if (known.length > ROWS) {
      button(this, 240, 152 + ROWS * 38, 140, 26, `레시피 ${this.recipePage + 1}/${Math.ceil(known.length / ROWS)} ▶`, () => {
        this.recipePage = (this.recipePage + 1) % Math.ceil(known.length / ROWS);
        this.scene.restart();
      }, { size: 12 });
    }

    // 오른쪽: 내 장비 (클릭 = 장착/해제, 강화 버튼)
    text(this, 480, 116, '내 장비 (클릭: 들고 가기 / 빼기)', 14);
    const equipped = new Map(Object.entries(m.loadout).map(([sl, uid]) => [uid, sl as EquipSlot]));
    const inv = m.inventory.slice(this.invPage * ROWS, (this.invPage + 1) * ROWS);
    inv.forEach((it, i) => {
      const sl = equipped.get(it.uid);
      const label = `${sl ? `[${SLOT_LABEL[sl]}] ` : ''}${it.name} · ${it.weight}kg\n${describeItem(it).replace('\n', ' · ')}`;
      const y = 156 + i * 40;
      button(this, 690, y, 330, 36, label, () => {
        toggleEquip(m, it.uid);
        saveMeta();
        this.scene.restart();
      }, { size: 11, selected: !!sl, color: RARITY_COLOR[it.rarity] });
      const cost = enhanceCost(it);
      const canUp = it.enhance < maxEnhance(m) && hasAll(m.materials, cost);
      button(this, 900, y, 90, 36, maxEnhance(m) === 0 ? '강화는\n대장간 1단계부터' : it.enhance >= maxEnhance(m) ? `강화 +${it.enhance}\n최대` : `강화 →+${it.enhance + 1}`, () => {
        if (enhanceItem(m, it.uid, cost)) {
          this.note = `${recipeName(recipeById(it.recipe))} 강화 +${it.enhance + 1}`;
          saveMeta();
          this.scene.restart();
        }
      }, { size: 11, enabled: canUp });
      if (it.enhance < maxEnhance(m)) {
        // 강화 비용은 마우스를 올리면 보인다
        const tip = text(this, 690, y + 22, `강화 비용: ${describeBag(cost, m.materials)}`, 10, COLORS.dim, 0.5).setVisible(false);
        this.add.zone(900, y, 90, 36).setInteractive().on('pointerover', () => tip.setVisible(true)).on('pointerout', () => tip.setVisible(false));
      }
    });
    if (m.inventory.length > ROWS) {
      button(this, 690, 156 + ROWS * 40, 140, 26, `장비 ${this.invPage + 1}/${Math.ceil(m.inventory.length / ROWS)} ▶`, () => {
        this.invPage = (this.invPage + 1) % Math.ceil(m.inventory.length / ROWS);
        this.scene.restart();
      }, { size: 12 });
    }

    text(this, W / 2, 500, '강화하면 강해지지만 0.5kg씩 무거워진다. 강화 비용은 강화 버튼에 마우스를 올리면 보인다.', 12, COLORS.dim, 0.5);
    button(this, 80, 500, 120, 36, '마을로', () => {
      this.note = '';
      this.scene.start('Town');
    }, { key: 'ESC', size: 14 });
  }
}
