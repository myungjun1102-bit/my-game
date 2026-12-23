/**
 * 밸런스 수치는 전부 여기에 모아 둔다. (GAME_PLAN.md 5-3 초안 수치 기준)
 * 값을 바꾸고 브라우저를 새로고침하면 바로 반영된다.
 */
export const BALANCE = {
  /** 탑 높이 (층 수). 2026-12-11 20층 → 10층 */
  floors: 10,
  /** 보스 층. 마지막 보스를 이기면 옥상에서 뛰어내려야 한다 */
  bossFloors: [5, 10],

  /**
   * 층 = 방 여러 개가 문으로 이어진 구조 (2026-12-09 사용자 요청).
   * 층에 올라오거나 방에 들어가면 항상 방 가운데에서 시작한다.
   * 문은 방의 왼쪽 끝·오른쪽 끝, 또는 그 사이 중간 어딘가에 있다.
   */
  floor: {
    /** 입구 홀 + 던전 3개, 던전마다 방 3~4개 (끝 방은 정예 또는 보물창고) */
    hallWidth: 1500,
    hallDoorX: [250, 500, 1010],
    dungeons: 3,
    dungeonRoomsMin: 6,
    dungeonRoomsMax: 8,
    /** 던전에 잠긴 방(막다른 방, 열쇠는 던전 안 다른 방)이 있을 확률 */
    lockedChance: 0.6,
    /** 함정 피해 = base + perFloor × 층 */
    trapBase: 6,
    trapPerFloor: 2,
    /** 계단이 열리려면 클리어해야 하는 던전 수 */
    dungeonsToClear: 2,
    /** 끝 방이 정예일 확률 (아니면 보물창고) */
    eliteFinalChance: 0.5,
    /** 방 너비(px) 범위 */
    roomWidthMin: 1000,
    roomWidthMax: 1400,
    /** 방 내용물 가중치 (첫 방과 계단 방 제외) */
    contentWeights: { monster: 4, treasure: 1.2, elite: 0.4, trap: 1, rest: 0.6, shop: 0.5, event: 1, empty: 1 },
    /** 이 층부터 등장 */
    contentMinFloor: { monster: 1, treasure: 1, elite: 3, trap: 1, rest: 1, shop: 2, event: 2, empty: 1 },
    /** 층마다 숨은 탈출구 0~2개 */
    exitChances: [0.35, 0.45, 0.2],
    /** 탈출구가 이 층 수 동안 없었으면 다음 층에 꼭 하나 */
    /** 문으로 들어오면 문에서 이만큼 안쪽에서 시작 */
    arriveOffset: 50,
    /** 몬스터·함정은 문에서 이만큼 떨어뜨린다 (들어오자마자 부딪히지 않게) */
    dangerDoorGap: 200,
    exitGuaranteeEvery: 2,
    /** 탈출구는 이 거리(px)까지 다가가야 보인다 */
    exitRevealDistance: 130,
    walkSpeed: 280,
    /** 보물 상자가 레시피 두루마리일 확률 (아니면 재료) */
    treasureScrollChance: 0.3,
    /** 던전 끝 보물창고가 두루마리를 줄 확률 ('레시피 냄새' 던전은 확정) */
    vaultScrollChance: 0.5,
  },

  player: {
    hp: 100,
    atk: 10,
    def: 0,
    /** 기본 속도 = 게이지가 차는 빠르기. 무게는 combat.weightStep마다 게이지 -10% */
    speed: 10,
  },

  enemy: {
    /** 기획 초안은 체력 30×1.15^(n-1), 공격 5×1.12^(n-1). 초반이 너무 쉽고 20층이 너무 세서 조정 */
    /** 10층으로 줄이면서 20층 곡선(1.13, 1.09)을 압축. 2026-12-23 사용자 "1층부터 난이도 높게, 체력이 너무 적다" → 체력 45×1.294 → 110×1.2, 공격 6 → 6.5 */
    hpBase: 110,
    hpGrowth: 1.2,
    atkBase: 6.5,
    atkGrowth: 1.199,
    eliteMult: 1.6,
  },

  /**
   * 게이지 전투 (2026-12-11 기획): 게이지가 차면 자동 공격 (예약한 행동이 있으면 그것).
   * 손맛은 타이밍 패링.
   */
  /**
   * 주고받는 리듬 전투 (2026-12-23): 몬스터 박자(monsters.ts beat·phrases)에 맞춰 패링하고, 빈틈에 같은 박자로 반격.
   * 박자 단위는 몬스터 박자 간격.
   */
  rhythm: {
    /** 전투 시작 후 첫 박자까지(초), 공격 묶음 사이 대기 박자 수 */
    startDelay: 0.8,
    idleBeats: 2,
    /** 준비 동작 길이(박자): 약타 / 강타 */
    lightWindup: 0.8,
    heavyWindup: 1.4,
    /** 빈틈 박자 수, 강타를 막으면 더해지는 박자 */
    openBeats: 3,
    heavyParryExtra: 1,
    /** 판정 창(±초): 퍼펙트 / 굿 */
    perfectWindow: 0.06,
    goodWindow: 0.13,
    /** 반격 = 공격력 × basicPower (퍼펙트 ×perfectMult, 묶음을 다 막았으면 ×cleanBonus) */
    basicPower: 0.7,
    perfectMult: 1.25,
    cleanBonus: 1.5,
    /** 빈틈이 아닐 때 공격 배율 (엇박 피해 감소는 2026-12-23 없앰: 엇박은 콤보 끊김 + offbeatLock만) */
    pokeMult: 0.25,
    /** 합: 몬스터 공격이 맞기 이 시간(초) 안에 공격 키 → 둘 다 무효 */
    clashWindow: 0.05,
    /** 엇박으로 치면 공격 못 하는 시간(초), 휘두른 뒤 다시 치기까지(초, 무거우면 길어짐) */
    offbeatLock: 1,
    recover: 0.25,
    /** 콤보 (패링·반격이 이어질 때): 1번마다 +comboStep, 최대 +comboMax */
    comboStep: 0.08,
    comboMax: 0.8,
    /** MP: 최대, 시작, 반격 퍼펙트·굿, 패링(약타·강타) */
    mpMax: 100,
    mpStart: 20,
    mpPerfect: 10,
    mpGood: 7,
    mpParry: 8,
    mpParryHeavy: 20,
    /** 공포: cueFadeFrom부터 박자 들썩임(모션)이 작아진다 (1당 -cueFadePer, 최소 cueMin) */
    cueFadeFrom: 5,
    cueFadePer: 0.15,
    cueMin: 0.2,
  },

  combat: {
    /** 부위 반응별 피해 배율 */
    reactionMult: { weak: 2, normal: 1, hard: 0.5 },
    /** 게이지 100을 채우는 빠르기 = 속도 × gaugePerSpeed (초당) */
    gaugePerSpeed: 6,
    /** 무게 weightStep kg마다 게이지 속도 -weightSlow (최소 minGaugeMult) */
    weightStep: 5,
    weightSlow: 0.1,
    minGaugeMult: 0.3,
    /** 내 행동이 실제로 나가기까지 걸리는 시간(초). 이 사이에 적 공격이 오면 패링으로 취소 가능 */
    actionTime: 0.45,
    /** 적이 덤벼드는 모션이 시작되는 시점(맞기 몇 초 전). 공포 0일 때 패링 창보다 조금 짧다 */
    lungeTime: 0.14,
    /** 패링 타이밍 창(초): 맞기 직전 이 시간 안에 누르면 성공. 공포 1당 줄어듦 */
    parryWindow: 0.26,
    parryWindowPerFear: 0.015,
    parryWindowMin: 0.08,
    /** 패링 실패(창 밖에서 누름): 이 시간 동안 공격이 안 나가고(빈틈), 그 안에 맞으면 받는 피해 배율 */
    missFreeze: 0.6,
    earlyMult: 1.5,
    /** 패링 성공: 이 시간 동안 적 게이지 -30% (흐트러짐), 내 피해 +30% (기세). 연속 성공하면 갱신 */
    parryBuffTime: 3,
    staggerSlow: 0.3,
    momentumBoost: 0.3,
    /** 패링 성공: 작은 반격 피해(공격력 배율, 강타는 2배) */
    parryCounter: 0.25,
    /** 약타(묶음 중 마지막이 아닌 공격) 피해 배율 */
    lightMult: 0.5,
    parryEnemyGauge: 40,
    parryRefund: 50,
    /** 지능 높은 적: 같은 부위를 이만큼 연달아 노리면 막고 반격 (공격력 배율) */
    enemyParryStreak: 3,
    enemyParryCounter: 0.6,
    /** 자동 공격 부위: 도감에 약점이 있으면 약점 확률, 도감 보기를 쓰면 */
    weakOddsKnown: 0.6,
    weakOddsRevealed: 0.8,
    /** 눈을 맞으면 적이 이 확률로 빗나감 (적 공격 횟수) */
    blindMiss: 0.35,
    blindTurns: 2,
    /** 다리를 맞으면 적 게이지 속도 배율 */
    slowMult: 0.7,
    /** 팔을 맞으면 적 공격력 배율 (한 번만) */
    weakenMult: 0.75,
    /** 견제: 적 게이지 감소 (예고 중인 공격도 취소) */
    stunGauge: 50,
    /** 공포 공격: 공격력 배율, 공포 증가 (도감에 약점이 기록된 적이면 절반) */
    fearAttackMult: 0.5,
    fearAttackGain: 2,
    /** 재료 던지기 피해 = base + 가치 × perValue + 층 × perFloor */
    throwBase: 8,
    throwPerValue: 4,
    throwPerFloor: 1.5,
  },

  /** 공포 (0~10) */
  /** 재료 등급 (뼛조각·질긴 가죽·쇳조각·힘줄): 무게는 같고 가치 ×1/×2.5/×6. floors = 괜찮은·쓸모있는이 떨어지기 시작하는 층 */
  grade: { valueMult: [1, 2.5, 6], floors: [4, 7], borderMix: 0.3, mergeCount: 3 },
  /** 마을 재료 교환소 (처음부터 열림): 내는 가치의 rate만큼 받음(내림). 공포 결정은 받을 수 없다 */
  exchange: { rate: 0.6, notReceivable: ['core'] as const },
  /** 구석 미니맵: 공포가 fadeFrom부터 흐려지고, hideUnknownAt부터 안 가 본 방(?)이 사라진다 */
  minimap: { fadeFrom: 4, fadePerFear: 0.1, minAlpha: 0.3, hideUnknownAt: 8 },
  fear: {
    max: 10,
    perStairs: 1,
    /** 던전 하나를 끝낼 때, 어두운 던전에 들어갈 때 */
    perDungeonClear: 1,
    darkDungeon: 1,
    restReduce: 3,
    weakHitReduce: 1,
    /** 시야 반경(px): 공포 0일 때 ~ 10일 때 */
    visionMax: 700,
    visionMin: 150,
    /**
     * 공포 = 정보가 사라진다 (2026-12-09 사용자 결정. 맵은 바뀌지 않는다)
     * - 시야가 좁아지고, 숨은 탈출구는 더 가까이 가야 보인다
     * - 전투에서 적의 다음 행동이 ???로 흐려진다 (도감에 약점이 기록된 적은 덜)
     * - 공포가 아주 높으면 도감에 적어 둔 부위 반응도 떠오르지 않는다
     * - 어둠 속에 헛것(몬스터 그림자)이 보였다 사라진다
     */
    /** 공포 1당 탈출구가 보이는 거리 감소 비율 */
    revealShrinkPerFear: 0.06,
    intentHideFrom: 3,
    intentHidePer: 0.12,
    intentHideMax: 0.8,
    /** 이 공포 이상이면 부위 반응(도감)이 떠오르지 않는다 */
    forgetPartsAt: 8,
    /** 헛것이 보이기 시작하는 공포, 평균 간격(초) */
    hallucinationFrom: 3,
    hallucinationGap: 6,
  },

  /** 재료 드랍 (금화 폐지). 쓰러뜨린 부위에 따라 재료가 다르다 */
  loot: {
    /** 마지막으로 때린 부위의 재료 개수 = 1 + floor((층-1) / perFloorStep) */
    perFloorStep: 2,
    /** '재료 많음' 던전: 몬스터 재료 +1 */
    richBonus: 1,
    eliteMult: 2,
    /** 정예가 레시피 두루마리를 떨어뜨릴 확률, 공포 결정을 떨어뜨릴 확률 */
    eliteScrollChance: 0.4,
    eliteCoreChance: 0.5,
    bossCores: 3,
  },

  rest: { healRatio: 0.3, canopyRepair: 1 },
  /** 탑 안 상점: 재료(가치)로 소모품만 산다. 가격 = base + perFloor × 층 */
  shop: {
    potion: { base: 6, perFloor: 0.6, heal: 0.35 },
    tonic: { base: 8, perFloor: 0.6, fear: 3 },
    repair: { base: 10, perFloor: 0.8 },
  },

  /** 낙하산 종류 (마을 낙하산 공방에서 해금) */
  canopies: {
    basic: { label: '기본', optimal: 15, durability: 3, steer: 1 },
    sturdy: { label: '튼튼한', optimal: 15, durability: 4, steer: 1 },
    wide: { label: '넓은', optimal: 25, durability: 3, steer: 1 },
    nimble: { label: '날렵한', optimal: 12, durability: 3, steer: 1.3 },
  },

  fall: {
    /** 층당 낙하 거리 (픽셀) */
    distancePerFloor: 840,
    /** 기본 낙하 속도 (px/s) */
    baseFallSpeed: 110,
    /**
     * 무게 규칙 (GAME_PLAN 5-3): 적정 무게까지는 영향 없음.
     * 적정 무게를 1kg 넘을 때마다 낙하 속도 +5%, 조작 -5%.
     * 적정 무게의 1.5배를 넘으면 낙하산을 펼 수 없다 (짐을 버려야 함).
     */
    overSpeedPerKg: 0.05,
    overSteerPerKg: 0.05,
    /** 조작이 이 아래로는 안 떨어진다 */
    minSteerFactor: 0.2,
    maxOverRatio: 1.5,
    /** 좌우 가속도 */
    steerAccel: 1100,
    /** 좌우 최대 속도 */
    steerMaxSpeed: 330,
    /** 부딪힌 뒤 무적 시간 (초) */
    invulnSeconds: 1.0,
    /** 낙하 중 탑 벽에 나타나는 숨은 입구 → 히든 방 */
    hidden: {
      /** 이 층 이상에서 뛰어내릴 때만 나온다 */
      minFloor: 2,
      /** 나올 확률 (기획 초안은 30%, 프로토타입에서 자주 보려고 높여 둠) */
      chance: 0.5,
      /** 낙하 거리 중 몇 % 지점에 나오는지 (범위) */
      minProgress: 0.25,
      maxProgress: 0.65,
      /** 입구가 벽에서 튀어나온 폭(px). 작을수록 벽에 바짝 붙어야 들어간다 */
      reach: 40,
      height: 70,
      /** 유령 비단: 이번 판 동안 무게 -4kg */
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
    intensityPerFloor: 0.24,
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

  /** 마을 건물 4개 × 3단계 */
  town: {
    /** 건물 단계별 비용 (재료) */
    costs: [
      { bone: 4, hide: 4 },
      { iron: 4, sinew: 3, lens: 2 },
      { stone: 3, core: 2, feather: 4 },
    ],
    /** 약방: 최대 체력 */
    apothecaryHp: [20, 40, 60],
    /** 낙하산 공방: 단계별 해금 */
    workshopUnlocks: ['sturdy', 'wide', 'nimble'],
    /** 대장간: 단계별로 만들 수 있는 최고 등급 (0단계부터), 강화 최대치 */
    smithyMaxRarity: ['common', 'rare', 'legend', 'legend'],
    smithyMaxEnhance: [0, 1, 2, 3],
    /** 강화 1단계마다: 공격·방어 +25%(최소 1), 장신구 체력 +5, 무게 +0.5kg */
    enhanceStat: 0.25,
    enhanceWeight: 0.5,
    /** 망루: 층에 들어서면 미리 표시되는 탈출구 수 */
    watchtowerReveal: [1, 2, 3],
  },
} as const;

export type CanopyId = keyof typeof BALANCE.canopies;
export type BuildingId = 'apothecary' | 'smithy' | 'workshop' | 'watchtower';
