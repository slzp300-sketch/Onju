/**
 * 루틴 화면의 시간대 4칸(아침·점심·저녁·밤)의 시각 계산. 순수 함수만 둔다.
 *
 * 하루는 '하루가 바뀌는 시각'(dayStartHour, 기본 0시, 0~6시 중 사용자가 고름)에 넘어간다.
 *  - 아침 = 하루 시작 ~ 11시 (단, 5시 전은 아직 해 뜨기 전이라 돌멩이는 출발점에 있다)
 *  - 점심 = 11 ~ 17시, 저녁 = 17 ~ 21시, 밤 = 21시 ~ 하루가 바뀌는 시각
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

export function formatClock(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
}
