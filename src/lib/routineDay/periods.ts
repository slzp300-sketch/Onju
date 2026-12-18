/**
 * 루틴 화면의 시간대 4칸(아침·점심·저녁·밤)과 하늘·해·달 계산.
 * 값은 움직이는 시안(v21)과 같다. 화면 밖에서도 쓰도록 순수 함수로 둔다.
 */

export type Period = 'am' | 'noon' | 'ev' | 'night';

export const PERIODS: readonly Period[] = ['am', 'noon', 'ev', 'night'];

export const PERIOD_LABEL: Record<Period, string> = { am: '아침', noon: '점심', ev: '저녁', night: '밤' };

/** 각 시간대가 시작·끝나는 하루 중 분. 밤은 다음 날 새벽 5시까지(1740 = 24시 + 5시). */
const PERIOD_RANGE: Record<Period, [number, number]> = {
  am: [300, 660],      // 05:00 ~ 11:00
  noon: [660, 1020],   // 11:00 ~ 17:00
  ev: [1020, 1260],    // 17:00 ~ 21:00
  night: [1260, 1740], // 21:00 ~ 다음 날 05:00
};

export function minutesOfDay(date: Date): number {
  return date.getHours() * 60 + date.getMinutes();
}

export function periodIndex(period: Period): number {
  return PERIODS.indexOf(period);
}

/** 지금 시각이 속한 시간대. 자정~새벽 5시는 그날의 밤으로 본다. */
export function periodAt(minutes: number): Period {
  if (minutes < 300 || minutes >= 1260) return 'night';
  if (minutes < 660) return 'am';
  if (minutes < 1020) return 'noon';
  return 'ev';
}

/** 그 시간대가 얼마나 지났는지 0~1. 돌멩이 위치와 해·달 위치에 쓴다. */
export function periodFraction(period: Period, minutes: number): number {
  const n = period === 'night' && minutes < 300 ? minutes + 1440 : minutes;
  const [a, b] = PERIOD_RANGE[period];
  return Math.max(0, Math.min(1, (n - a) / (b - a)));
}

/**
 * 해·달이 칸 안에서 놓일 자리(칸 너비·높이에 대한 비율 x, y).
 * 아침은 낮게 떠오르고, 점심은 위에서 머물고, 저녁은 내려가고, 밤엔 달이 오른쪽에서 왼쪽으로 간다.
 */
export function celestialPosition(period: Period, f: number): { x: number; y: number } {
  if (period === 'night') return { x: 0.85 - 0.7 * f, y: 0.5 - 0.36 * Math.sin(Math.PI * f) };
  if (period === 'am') return { x: 0.14 + 0.72 * f, y: 0.46 - 0.3 * f };
  if (period === 'noon') return { x: 0.14 + 0.72 * f, y: 0.2 - 0.08 * Math.sin(Math.PI * f) };
  return { x: 0.14 + 0.72 * f, y: 0.22 + 0.5 * f };
}

type Rgb = [number, number, number];
const hex = (c: string): Rgb => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)) as Rgb;
const mix = (a: string, b: string, t: number): Rgb => {
  const A = hex(a), B = hex(b);
  return A.map((v, i) => Math.round(v + (B[i] - v) * t)) as Rgb;
};
const rgb = (c: Rgb) => `rgb(${c.join(',')})`;

/** 해 색: 아침엔 주황빛, 낮엔 노랑, 저녁엔 붉은 주황. */
export function sunColor(period: Period, f: number): string {
  const d = (periodIndex(period) + f) / 3;
  if (d < 0.33) return rgb(mix('#FFC98A', '#FFD34D', d * 3));
  if (d < 0.66) return rgb(hex('#FFD34D'));
  return rgb(mix('#FFD34D', '#F07A3E', Math.min(1, (d - 0.66) * 3)));
}

/** 네 칸을 이어 붙인 하늘 색 띠. 위치(%)와 색. 시안 v16 값. */
const SKY_STOPS: readonly [number, string][] = [
  [0, '#E8ECF4'], [12, '#EDEBF1'], [22, '#F8ECE3'], [30, '#FFF4D2'], [44, '#FFF8E4'], [52, '#FBE7CF'],
  [58, '#F4D6C2'], [66, '#E8B9A8'], [72, '#C99AA6'], [77, '#3A3550'], [81, '#262A3B'], [100, '#1A1C2C'],
];

/** 하늘 띠 전체를 한 줄 그라데이션으로. 네 칸을 감싸는 판에 깔아 칸 사이가 이어지게 한다. */
export const SKY_GRADIENT = `linear-gradient(180deg, ${SKY_STOPS.map(([p, c]) => `${c} ${p}%`).join(', ')})`;

/** 하늘 띠의 f% 지점 색. 위쪽 머리 부분 색을 스크롤 위치에 맞출 때 쓴다. */
export function skyColorAt(percent: number): Rgb {
  const f = Math.max(0, Math.min(100, percent));
  let a = SKY_STOPS[0], b = SKY_STOPS[SKY_STOPS.length - 1];
  for (let i = 0; i < SKY_STOPS.length - 1; i++) {
    if (f >= SKY_STOPS[i][0] && f <= SKY_STOPS[i + 1][0]) { a = SKY_STOPS[i]; b = SKY_STOPS[i + 1]; break; }
  }
  const t = b[0] === a[0] ? 0 : (f - a[0]) / (b[0] - a[0]);
  return mix(a[1], b[1], t);
}

/** 어두운 하늘이면 머리 글씨를 밝게 바꾼다. */
export function isDarkSky(c: Rgb): boolean {
  return (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255 < 0.55;
}

export function formatClock(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}
