/**
 * 밸런스 수치는 전부 여기에 모아 둔다.
 * 값을 바꾸고 브라우저를 새로고침하면 바로 반영된다.
 */
export const BALANCE = {
  /** 탑 높이 (층 수) */
  floors: 10,
  /** 마지막 층은 보스 방 하나만 나오고, 이기면 옥상에서 뛰어내려야 한다 */
  bossFloor: 10,

  /**
   * 방 단위 분기: 매 층마다 문(방) 몇 개 중 하나를 고른다.
   * 방 종류: 전투·정예·휴식·발코니(탈출 지점)·상점·이벤트 (2026-12-09 기획 결정)
   * 방이 하는 일은 src/logic/rooms.ts, 이벤트 내용은 src/logic/events.ts
   */
  rooms: {
    doorsPerFloor: 3,
    /** 문에 나올 확률 가중치 (0이면 안 나옴) */
    weights: { combat: 6, elite: 2, rest: 1.2, balcony: 1.5, shop: 1.2, event: 1.5 },
    /** 이 층부터 등장 */
    minFloor: { combat: 1, elite: 2, rest: 2, balcony: 2, shop: 3, event: 2 },
    /** 발코니가 이 층 수 동안 안 나왔으면 다음 층에 하나는 꼭 나온다 */
    balconyGuaranteeEvery: 3,
    eliteMult: 1.6,
    eliteGoldMult: 2,
    /** 정예 방 보상 장비는 몇 층 위 수준인지 */
    eliteItemFloorBonus: 1,
    restHealRatio: 0.35,
    bossMult: 1.5,
    shop: {
      items: 3,
      /** 장비 가격 = 장비 값 * priceMult */
      priceMult: 1.5,
      healCostPerFloor: 8,
      healRatio: 0.3,
    },
  },

  player: {
    hp: 50,
    atk: 6,
    def: 1,
    /** 초당 공격 횟수 */
    speed: 1.0,
    /** 층을 깰 때마다 최대 체력의 몇 %를 회복하는지 */
    healPerFloor: 0.15,
  },

  enemy: {
    hpBase: 22,
    hpPerFloor: 13,
    atkBase: 4,
    atkPerFloor: 2.0,
    defPerFloor: 0.6,
    speedBase: 0.8,
    speedPerFloor: 0.04,
  },

  /** 방어가 이 값이면 받는 피해가 절반 */
  defenseHalf: 10,

  /** 턴제 전투 (임시 규칙) */
  combat: {
    /** 적이 다음 행동을 고를 확률 가중치 */
    intentWeights: { attack: 6, heavy: 2.5, guard: 1.5 },
    heavyMult: 1.8,
    /** 적이 방어 태세일 때 내 공격 피해 배율 */
    enemyGuardMult: 0.5,
    /** 내가 방어할 때 받는 피해 배율 */
    playerGuardMult: 0.3,
    startSp: 1,
    maxSp: 3,
    skillCost: 2,
    skillMult: 2,
    /** 속도 1 초과분당 연속 공격 확률 */
    doubleHitPerSpeed: 0.5,
    maxDoubleHit: 0.6,
  },

  loot: {
    /** 층을 깰 때 얻는 골드 = goldPerFloor * 층 */
    goldPerFloor: 10,
    /** 꼭대기(치료제)에 도달했을 때 보너스 골드 */
    summitBonus: 150,
    /** 골드 몇 개당 무게 1kg인지 */
    goldPerWeight: 50,
    /** 장비 능력치가 층마다 몇 % 강해지는지 */
    itemScalePerFloor: 0.25,
    /** 죽거나 추락했을 때 남는 비율 */
    keepOnFail: 0.2,
  },

  fall: {
    /** 층당 낙하 거리 (픽셀) */
    distancePerFloor: 420,
    /** 기본 낙하 속도 (px/s) */
    baseFallSpeed: 110,
    /**
     * 무게 규칙 (GAME_PLAN 5-3): 적정 무게까지는 영향 없음.
     * 적정 무게를 1kg 넘을 때마다 낙하 속도 +5%, 조작 -5%.
     * 적정 무게의 1.5배를 넘으면 낙하산을 펼 수 없다 (짐을 버려야 함).
     */
    canopyOptimalWeight: 15,
    overSpeedPerKg: 0.05,
    overSteerPerKg: 0.05,
    /** 조작이 이 아래로는 안 떨어진다 */
    minSteerFactor: 0.2,
    maxOverRatio: 1.5,
    /** 좌우 가속도 */
    steerAccel: 1100,
    /** 좌우 최대 속도 */
    steerMaxSpeed: 330,
    /** 낙하산 기본 내구도 (부딪힐 수 있는 횟수) */
    canopyDurability: 3,
    /** 부딪힌 뒤 무적 시간 (초) */
    invulnSeconds: 1.0,
    /** 낙하 중 탑 벽에 나타나는 숨은 입구 → 히든 방 */
    hidden: {
      /** 이 층 이상에서 뛰어내릴 때만 나온다 */
      minFloor: 3,
      /** 나올 확률 (기획 초안은 30%, 프로토타입에서 자주 보려고 높여 둠) */
      chance: 0.5,
      /** 낙하 거리 중 몇 % 지점에 나오는지 (범위) */
      minProgress: 0.25,
      maxProgress: 0.65,
      /** 입구가 벽에서 튀어나온 폭(px). 작을수록 벽에 바짝 붙어야 들어간다 */
      reach: 40,
      height: 70,
      /** 금괴: 골드 = goldPerFloor * 층 */
      goldPerFloor: 40,
      /** 유령 비단: 무게를 줄여 주는 장신구 */
      silkWeight: -4,
      /** 히든 방이 정예 전투일 확률 (아니면 보물 방) */
      fightChance: 0.4,
    },
  },

  /**
   * 낙하 중 방해 요소는 날씨 하나뿐이다. 뛰어내릴 때마다 날씨 하나가 정해진다.
   * 높은 층일수록 세진다: 세기 = 1 + (층 - 1) * intensityPerFloor
   */
  weather: {
    intensityPerFloor: 0.12,
    /** 나올 확률 가중치 */
    weights: { wind: 1, lightning: 1, hail: 1, blizzard: 1 },
    wind: {
      /** 돌풍 사이 간격 (초) */
      gapMin: 2.2,
      gapMax: 3.6,
      warnSeconds: 0.8,
      gustSeconds: 1.3,
      /** 돌풍이 미는 힘. 무거울수록 덜 밀린다: 힘 / (1 + 무게 * resistPerWeight) */
      gustAccel: 900,
      resistPerWeight: 0.05,
      /** 이 속도 이상으로 벽에 부딪히면 낙하산이 상한다 */
      wallHitSpeed: 230,
    },
    lightning: {
      gapMin: 1.4,
      gapMax: 2.4,
      warnSeconds: 0.9,
      columnWidth: 80,
    },
    hail: {
      /** 초당 우박 수 (세기만큼 곱함) */
      perSecond: 2.2,
      speedMin: 260,
      speedMax: 380,
      size: 12,
    },
    blizzard: {
      /** 초당 눈덩이 수 */
      perSecond: 1.3,
      /** 화면 아래쪽이 이 y부터 하얗게 가려진다 (작을수록 시야가 좁음) */
      visibleUntil: 330,
      drift: 60,
    },
  },

  upgrades: {
    maxHp: { label: '최대 체력 +10', perLevel: 10, baseCost: 40, maxLevel: 5 },
    canopy: { label: '낙하산 내구도 +1', perLevel: 1, baseCost: 60, maxLevel: 3 },
  },
} as const;

export type UpgradeId = keyof typeof BALANCE.upgrades;
