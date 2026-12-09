import { BALANCE } from '../balance';
import { Rng } from './rng';

/**
 * 낙하 중 유일한 방해 요소: 날씨.
 * 새 날씨를 넣으려면 여기 정의 + balance.ts weather + FallScene 처리 추가.
 */
export type WeatherKind = 'wind' | 'lightning' | 'hail' | 'blizzard';

export interface WeatherInfo {
  kind: WeatherKind;
  label: string;
  /** 발코니에서 보여줄 설명 */
  hint: string;
  color: string;
}

export const WEATHERS: Record<WeatherKind, WeatherInfo> = {
  wind: {
    kind: 'wind',
    label: '비바람',
    hint: '돌풍이 옆으로 민다. 무거울수록 덜 밀린다. 벽에 세게 부딪히면 위험.',
    color: '#8fc3e8',
  },
  lightning: {
    kind: 'lightning',
    label: '번개',
    hint: '번쩍이는 기둥이 보이면 그 자리를 피해야 한다.',
    color: '#ffe066',
  },
  hail: {
    kind: 'hail',
    label: '우박',
    hint: '위에서 우박이 쏟아진다. 좌우로 피하자.',
    color: '#d0d8e0',
  },
  blizzard: {
    kind: 'blizzard',
    label: '눈보라',
    hint: '앞이 잘 안 보인다. 눈덩이가 갑자기 나타난다.',
    color: '#f4f8ff',
  },
};

export function rollWeather(rng: Rng): WeatherKind {
  const w = BALANCE.weather.weights;
  const kinds = Object.keys(w) as WeatherKind[];
  const total = kinds.reduce((s, k) => s + w[k], 0);
  let r = rng() * total;
  for (const k of kinds) {
    r -= w[k];
    if (r <= 0) return k;
  }
  return kinds[kinds.length - 1];
}

export function weatherIntensity(floor: number): number {
  return 1 + (floor - 1) * BALANCE.weather.intensityPerFloor;
}

/** 돌풍이 미는 힘 (무거울수록 약함) */
export function gustAccel(floor: number, weight: number): number {
  const c = BALANCE.weather.wind;
  return (c.gustAccel * weatherIntensity(floor)) / (1 + weight * c.resistPerWeight);
}
