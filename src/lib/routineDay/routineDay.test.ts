import { describe, expect, it } from 'vitest';
import { celestialPos, fixedSky, isDarkSky, liveSky, periodAt, periodFraction } from './periods';
import { buildDayItems, guessPeriod, missedItems, periodCount, type DayInput } from './dayItems';
import type { DailyRoutine, Habit, PersonalRoutine, Todo } from '../../types';

const DATE = '2026-12-18'; // 금요일

const habit = (id: string, title: string, when: string): Habit => ({
  id, userId: '', title, emoji: '🌱', frequency: 'daily', when, createdAt: '2026-12-01T00:00:00.000Z',
});
const faith = (id: string, title: string, timeSlot?: DailyRoutine['timeSlot']): DailyRoutine => ({
  id, userId: '', title, type: 'faith', frequency: 'daily', isActive: true, order: 0, createdAt: '2026-12-01T00:00:00.000Z', timeSlot,
});
const todo = (id: string, title: string, createdAt: string, completed = false): Todo => ({
  id, userId: '', title, date: DATE, completed, createdAt,
});

const base = (patch: Partial<DayInput> = {}): DayInput => ({
  date: DATE, habits: [], habitLogs: [], bundles: [], faithRoutines: [], routineLogs: [], todos: [],
  slots: {}, moves: {}, faithAlt: [], ...patch,
});

describe('시간대 계산', () => {
  it('하루가 0시에 바뀌면 0~11시는 아침, 21~24시는 밤이다', () => {
    expect(periodAt(0)).toBe('am');
    expect(periodAt(4 * 60 + 59)).toBe('am');
    expect(periodAt(11 * 60)).toBe('noon');
    expect(periodAt(17 * 60)).toBe('ev');
    expect(periodAt(21 * 60)).toBe('night');
    expect(periodAt(23 * 60 + 59)).toBe('night');
  });

  it('하루가 3시에 바뀌면 0~3시는 전날 밤이다', () => {
    expect(periodAt(2 * 60, 3)).toBe('night');
    expect(periodAt(3 * 60, 3)).toBe('am');
    expect(periodFraction('night', 0, 3)).toBeCloseTo(0.5);
  });

  it('지난 정도는 0~1이고 해 뜨기 전 아침은 출발점이다', () => {
    expect(periodFraction('noon', 14 * 60)).toBeCloseTo(0.5);
    expect(periodFraction('am', 2 * 60)).toBe(0);
    expect(periodFraction('night', 21 * 60)).toBe(0);
    expect(periodFraction('night', 22 * 60 + 30)).toBeCloseTo(0.5);
  });

  it('실제 시각의 하늘은 바퀴처럼 이어진다: 자정 앞뒤 색이 같고, 낮은 밝고 밤은 어둡다', () => {
    const a = liveSky(1439).top, b = liveSky(0).top;
    expect(Math.max(...a.map((v, i) => Math.abs(v - b[i])))).toBeLessThanOrEqual(2);
    expect(isDarkSky(liveSky(13 * 60).top)).toBe(false);
    expect(isDarkSky(liveSky(23 * 60).top)).toBe(true);
    expect(liveSky(13 * 60).sun.opacity).toBe(1);
    expect(liveSky(13 * 60).moon.opacity).toBe(0);
    expect(liveSky(23 * 60).moon.opacity).toBe(1);
    expect(liveSky(23 * 60).stars).toBe(1);
  });

  it('1분 사이의 색 변화는 작다 (서서히 변함)', () => {
    for (let m = 0; m < 1440; m += 1) {
      const a = liveSky(m).top, b = liveSky(m + 1).top;
      expect(Math.max(...a.map((v, i) => Math.abs(v - b[i])))).toBeLessThanOrEqual(12);
    }
  });

  it('다른 시간대 칸은 고정 색이다', () => {
    expect(isDarkSky(fixedSky('night').top)).toBe(true);
    expect(isDarkSky(fixedSky('am').top)).toBe(false);
  });
});

describe('하루 항목 만들기', () => {
  it('언제 글자로 시간대를 짐작한다', () => {
    expect(guessPeriod('출근 전')).toBe('am');
    expect(guessPeriod('점심 먹고')).toBe('noon');
    expect(guessPeriod('퇴근 후 집 앞')).toBe('ev');
    expect(guessPeriod('자기 전에')).toBe('night');
    expect(guessPeriod('아무 때나')).toBeNull();
  });

  it('루틴(습관·묶음·신앙)은 왼쪽, 할 일은 오른쪽이고 묶음 안 습관은 따로 나오지 않는다', () => {
    const bundle: PersonalRoutine = { id: 'b1', userId: '', title: '출근 준비', emoji: '☀️', when: '출근 전', habitIds: ['h1', 'h2'], timerEnabled: true, createdAt: '' };
    const items = buildDayItems(base({
      habits: [habit('h1', '물 한 컵', ''), habit('h2', '스트레칭', ''), habit('h3', '저녁 걷기', '퇴근 후')],
      bundles: [bundle],
      faithRoutines: [faith('f1', '말씀 읽기', 'morning')],
      todos: [todo('t1', '보고서 보내기', '2026-12-18T04:00:00.000Z')],
    }));
    expect(items.map(i => [i.key, i.kind, i.kind === 'todo' ? '-' : i.period])).toEqual([
      ['bundle:b1', 'routine', 'am'],
      ['habit:h3', 'routine', 'ev'],
      ['faith:f1', 'routine', 'am'],
      ['todo:t1', 'todo', '-'],
    ]);
    expect(items[0].size).toBe(2);
  });

  it('체크 상태: 완료·대체·쉼을 구분하고 신앙 대체는 이 기기 값으로 표시한다', () => {
    const items = buildDayItems(base({
      habits: [habit('h1', 'A', ''), habit('h2', 'B', ''), habit('h3', 'C', '')],
      habitLogs: [
        { habitId: 'h1', date: DATE, completed: true },
        { habitId: 'h2', date: DATE, completed: false, substitute: true },
        { habitId: 'h3', date: DATE, completed: false, skipped: true },
      ],
      faithRoutines: [faith('f1', '기도'), faith('f2', '말씀')],
      faithAlt: ['f2'],
    }));
    const st = Object.fromEntries(items.map(i => [i.id, i.state]));
    expect(st).toEqual({ h1: 'done', h2: 'alt', h3: 'rest', f1: 'none', f2: 'alt' });
  });

  it('임시 저장 자리의 시간대가 짐작보다 먼저이고, 그날 옮긴 것이 가장 먼저다', () => {
    const habits = [habit('h1', '걷기', '퇴근 후')];
    expect(buildDayItems(base({ habits, slots: { 'habit:h1': 'night' } }))[0].period).toBe('night');
    expect(buildDayItems(base({ habits, slots: { 'habit:h1': 'night' }, moves: { 'habit:h1': 'noon' } }))[0].period).toBe('noon');
  });

  it('아직 못 한 일은 지나간 시간대에 남은 것만이고, 칸별 개수를 센다', () => {
    const items = buildDayItems(base({
      habits: [habit('h1', '아침 A', '아침'), habit('h2', '점심 B', '점심'), habit('h3', '저녁 C', '저녁')],
      habitLogs: [{ habitId: 'h1', date: DATE, completed: true }],
      todos: [todo('t1', '자료 출력', 'bad-date')],
    }));
    expect(missedItems(items, 'am')).toEqual([]);
    expect(missedItems(items, 'ev').map(i => i.id)).toEqual(['h2', 't1']);
    expect(periodCount(items, 'am')).toEqual({ done: 1, total: 2 });
  });
});

describe('해·달 자리 (시안 값)', () => {
  it('시간대가 지날수록 해는 왼쪽→오른쪽, 밤의 달은 오른쪽→왼쪽으로 간다', () => {
    expect(celestialPos('am', 0).x).toBeCloseTo(0.14);
    expect(celestialPos('am', 1).x).toBeCloseTo(0.86);
    expect(celestialPos('noon', 0.5).x).toBeCloseTo(0.5);
    expect(celestialPos('night', 0).x).toBeCloseTo(0.85);
    expect(celestialPos('night', 1).x).toBeCloseTo(0.15);
    expect(celestialPos('ev', 2).x).toBeCloseTo(0.86);
  });
});

describe('하루가 바뀌는 시각과 할 일의 기본 시간대', () => {
  it('3시에 하루가 바뀌면 새벽 1시에 만든 전날 할 일은 아침이 아니라 밤에 들어간다', () => {
    const late: Todo = { id: 't-late', userId: '', title: '정리', date: '2026-12-17', completed: false, createdAt: new Date(2026, 11, 18, 1, 0).toISOString() };
    const item = (dayStartHour: number) => buildDayItems(base({ date: '2026-12-17', todos: [late], dayStartHour }))[0];
    expect(item(3).period).toBe('night');
    // 0시에 바뀌는 설정에서는 다른 날에 만든 할 일이므로 아침이다.
    expect(item(0).period).toBe('am');
  });
});
