/**
 * 루틴 화면의 시간대 4칸(아침·점심·저녁·밤)과 하늘·해·달·별 계산. 순수 함수만 둔다.
 *
 * 하루는 '하루가 바뀌는 시각'(dayStartHour, 기본 0시, 0~6시 중 사용자가 고름)에 넘어간다.
 *  - 아침 = 하루 시작 ~ 11시 (단, 5시 전은 아직 해 뜨기 전이라 돌멩이는 출발점에 있다)
 *  - 점심 = 11 ~ 17시, 저녁 = 17 ~ 21시, 밤 = 21시 ~ 하루가 바뀌는 시각
 *
 * 하늘은 바퀴처럼 돈다(사용자 그림, 2026-12-18): 지금 시간대 칸은 실제 시각에 따라 색·해·달·별이
 * 끊김 없이 바뀌고, 한밤 → 새벽 → 아침으로 다시 이어진다. 다른 시간대 칸은 그 시간대의 고정 색이다.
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

export type Rgb = [number, number, number];
const hex = (c: string): Rgb => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)) as Rgb;
const mix = (A: Rgb, B: Rgb, t: number): Rgb => A.map((v, i) => Math.round(v + (B[i] - v) * t)) as Rgb;
export const rgb = (c: Rgb) => `rgb(${c.join(',')})`;

/** 다른 시간대 칸을 볼 때의 고정 배경 (위 색, 아래 색) — 디자인 기준판 시간대 배경 */
const PERIOD_BG: Record<Period, [string, string]> = {
  am: ['#E8ECF4', '#F8E9E1'],
  noon: ['#FFF4D2', '#FFFCF2'],
  ev: ['#F4D6C2', '#C99AA6'],
  night: ['#262A3B', '#1A1C2C'],
};

export function fixedSky(period: Period) {
  const [top, bottom] = PERIOD_BG[period];
  return { top: hex(top), bottom: hex(bottom) };
}

/** 하루를 한 바퀴로 본 하늘 색 (분, 색). 24시 다음은 다시 0시로 이어진다. */
const WHEEL: readonly [number, string][] = [
  [0, '#1A1C2C'], [270, '#222639'], [330, '#C9B6C8'], [390, '#E8ECF4'], [540, '#F3ECEC'],
  [660, '#FFF4D2'], [840, '#FFF8E4'], [990, '#FBE7CF'], [1050, '#F4D6C2'], [1140, '#E8B9A8'],
  [1200, '#C99AA6'], [1245, '#3A3550'], [1290, '#262A3B'], [1440, '#1A1C2C'],
];

function wheelColor(minutes: number): Rgb {
  const m = ((minutes % 1440) + 1440) % 1440;
  for (let i = 0; i < WHEEL.length - 1; i++) {
    const [a, ca] = WHEEL[i], [b, cb] = WHEEL[i + 1];
    if (m >= a && m <= b) return mix(hex(ca), hex(cb), (m - a) / (b - a));
  }
  return hex(WHEEL[0][1]);
}

interface LiveSky {
  top: Rgb;
  bottom: Rgb;
  /** 해: 칸 안 위치(0~1)·투명도·색. 05:30에 떠서 19:30에 진다. */
  sun: { x: number; y: number; opacity: number; color: string };
  /** 달: 18:30에 떠서 다음 날 05:30에 진다. */
  moon: { x: number; y: number; opacity: number };
  stars: number;
}

/**
 * 지금 칸 안에서 해·달이 있을 자리(칸 너비·높이 대비 0~1). 시안 값 그대로:
 * 시간대가 지나는 만큼 왼쪽에서 오른쪽으로(밤의 달은 오른쪽에서 왼쪽으로) 움직인다.
 */
export function celestialPos(period: Period, fraction: number): { x: number; y: number } {
  const f = Math.max(0, Math.min(1, fraction));
  if (period === 'night') return { x: 0.85 - 0.7 * f, y: 0.5 - 0.36 * Math.sin(Math.PI * f) };
  if (period === 'am') return { x: 0.14 + 0.72 * f, y: 0.46 - 0.3 * f };
  if (period === 'noon') return { x: 0.14 + 0.72 * f, y: 0.2 - 0.08 * Math.sin(Math.PI * f) };
  return { x: 0.14 + 0.72 * f, y: 0.22 + 0.5 * f };
}

/** 실제 시각의 하늘. 분 단위로 서서히 바뀐다. */
export function liveSky(minutes: number): LiveSky {
  const T = ((minutes % 1440) + 1440) % 1440;
  const arc = (k: number) => 0.5 - 0.36 * Math.sin(Math.PI * k);
  const u = (T - 330) / 840;
  const ku = Math.max(0, Math.min(1, u));
  const sunCol = ku < 0.5 ? mix(hex('#FFC98A'), hex('#FFD34D'), ku * 2) : mix(hex('#FFD34D'), hex('#F07A3E'), (ku - 0.5) * 2);
  const sunOpacity = u < -0.03 || u > 1.03 ? 0 : u < 0 ? (u + 0.03) / 0.03 : u > 0.95 ? Math.max(0, (1.03 - u) / 0.08) : 1;
  const m = ((T - 1110 + 1440) % 1440) / 660;
  const km = Math.min(1, m);
  const moonOpacity = m > 1 ? 0 : m < 0.05 ? m / 0.05 : m > 0.95 ? (1 - m) / 0.05 : 1;
  const stars = T >= 1230 || T < 300 ? 1 : T >= 1110 ? (T - 1110) / 120 : T < 360 ? (360 - T) / 60 : 0;
  return {
    top: wheelColor(T),
    bottom: wheelColor(T + 90),
    sun: { x: 0.12 + 0.76 * ku, y: arc(ku), opacity: sunOpacity, color: rgb(sunCol) },
    moon: { x: 0.88 - 0.76 * km, y: arc(km), opacity: Math.max(0, moonOpacity) },
    stars: Math.max(0, Math.min(1, stars)),
  };
}

export function mixRgb(a: Rgb, b: Rgb, t: number): Rgb {
  return mix(a, b, Math.max(0, Math.min(1, t)));
}

/** 어두운 하늘이면 머리 글씨를 밝게 바꾼다. */
export function isDarkSky(c: Rgb): boolean {
  return (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255 < 0.55;
}

export function formatClock(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}
