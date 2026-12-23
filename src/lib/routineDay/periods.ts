/**
 * 루틴 화면의 시간대 4칸(아침·점심·저녁·밤)과 하늘·해·달·별 계산. 순수 함수만 둔다.
 *
 * 하루는 '하루가 바뀌는 시각'(dayStartHour, 기본 0시, 0~6시 중 사용자가 고름)에 넘어간다.
 *  - 아침 = 하루 시작 ~ 11시 (단, 5시 전은 아직 해 뜨기 전이라 돌멩이는 출발점에 있다)
 *  - 점심 = 11 ~ 17시, 저녁 = 17 ~ 21시, 밤 = 21시 ~ 하루가 바뀌는 시각
 *
 * 배경은 흰 바탕에 시간대마다 옅은 파스텔 색조만 다르다(사용자 요청, 2026-12-23). 지금 시간대 칸은 실제 시각에 따라
 * 색이 끊김 없이 바뀌어 한밤 → 아침으로 다시 이어지고, 다른 시간대 칸은 그 시간대의 고정 색이다.
 */

export type Period = 'am' | 'noon' | 'ev' | 'night';

export const PERIODS: readonly Period[] = ['am', 'noon', 'ev', 'night'];

export const PERIOD_LABEL: Record<Period, string> = { am: '아침', noon: '점심', ev: '저녁', night: '밤' };

export const DAY_START_CHOICES = [0, 1, 2, 3, 4, 5, 6] as const;

export function minutesOfDay(date: Date): number {
  return date.getHours() * 60 + date.getMinutes();
}

export function periodIndex(period: Period): number {
  return PERIODS.indexOf(period);
}

/** 하루 시작 시각부터 센 분 (0시 시작이면 그대로, 3시 시작이면 0~3시는 전날의 24~27시) */
function logical(minutes: number, dayStartHour: number) {
  return minutes < dayStartHour * 60 ? minutes + 1440 : minutes;
}

/** 지금 시각이 그날의 어느 시간대인지 */
export function periodAt(minutes: number, dayStartHour = 0): Period {
  const n = logical(minutes, dayStartHour);
  if (n < 660) return 'am';
  if (n < 1020) return 'noon';
  if (n < 1260) return 'ev';
  return 'night';
}

/** 그 시간대가 얼마나 지났는지 0~1. 돌멩이 위치에 쓴다. */
export function periodFraction(period: Period, minutes: number, dayStartHour = 0): number {
  const n = logical(minutes, dayStartHour);
  const range: Record<Period, [number, number]> = {
    am: [Math.max(300, dayStartHour * 60), 660],
    noon: [660, 1020],
    ev: [1020, 1260],
    night: [1260, 1440 + dayStartHour * 60],
  };
  const [a, b] = range[period];
  return Math.max(0, Math.min(1, (n - a) / (b - a)));
}

type Rgb = [number, number, number];
const hex = (c: string): Rgb => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)) as Rgb;
const mix = (A: Rgb, B: Rgb, t: number): Rgb => A.map((v, i) => Math.round(v + (B[i] - v) * t)) as Rgb;
export const rgb = (c: Rgb) => `rgb(${c.join(',')})`;

interface Tint { top: Rgb; bottom: Rgb }

/** 시간대 배경 (위 색 → 아래 색). 위쪽만 옅은 파스텔이고 아래로 갈수록 흰색이 된다. */
const PERIOD_BG: Record<Period, Tint> = {
  am: { top: hex('#E3F1F8'), bottom: hex('#FFFFFF') },
  noon: { top: hex('#FFF5D6'), bottom: hex('#FFFFFF') },
  ev: { top: hex('#FDE5DD'), bottom: hex('#FFFFFF') },
  night: { top: hex('#E7E5F7'), bottom: hex('#FFFFFF') },
};

export function fixedSky(period: Period): Tint {
  return PERIOD_BG[period];
}

/** 하루를 한 바퀴로 본 배경 (분, 그때의 색). 사이 시각은 두 색을 섞고, 24시 다음은 다시 0시로 이어진다. */
const WHEEL: readonly [number, Period][] = [
  [0, 'night'], [300, 'night'], [390, 'am'], [600, 'am'], [720, 'noon'], [960, 'noon'],
  [1050, 'ev'], [1200, 'ev'], [1290, 'night'], [1440, 'night'],
];

/** 실제 시각의 배경. 분 단위로 서서히 바뀐다. */
export function liveSky(minutes: number): Tint {
  const m = ((minutes % 1440) + 1440) % 1440;
  const i = WHEEL.findIndex(([at]) => at > m) - 1;
  const [a, from] = WHEEL[i], [b, to] = WHEEL[i + 1];
  const t = (m - a) / (b - a);
  return { top: mix(PERIOD_BG[from].top, PERIOD_BG[to].top, t), bottom: mix(PERIOD_BG[from].bottom, PERIOD_BG[to].bottom, t) };
}

export function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  return mix(a, b, Math.max(0, Math.min(1, t)));
}

/** 어두운 배경이면 머리 글씨를 밝게 바꾼다. */
export function isDarkSky(c: Rgb): boolean {
  return (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255 < 0.55;
}

export function formatClock(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}
