import { describe, expect, it } from 'vitest';
import { createWheelPager } from './wheelPager';

/** 재현: PC에서 휠을 한 번 굴리면 칸이 위아래로 왔다 갔다 하거나, 빠르게 굴리면 칸을 건너뛰던 문제 */
const run = (events: Array<[number, number]>) => {
  const pager = createWheelPager();
  return events.map(([t, dy]) => pager.step(dy, 0, t, 660)).filter(x => x !== 0);
};

describe('휠로 칸 넘기기', () => {
  it('휠 한 번(100px)은 첫 이벤트에서 바로 한 칸 넘긴다', () => {
    expect(run([[0, 100]])).toEqual([1]);
  });
  it('Windows 부드러운 스크롤처럼 잘게 나뉜 한 번의 굴림도 한 칸만 넘긴다', () => {
    expect(run(Array.from({ length: 12 }, (_, i) => [i * 16, 9] as [number, number]))).toEqual([1]);
  });
  it('빠르게 세 번 굴려도(간격 120ms) 칸을 건너뛰지 않는다', () => {
    expect(run([[0, 100], [120, 100], [240, 100]])).toEqual([1]);
  });
  it('터치패드 관성처럼 길게 이어지는 이벤트도 한 칸만 넘긴다', () => {
    expect(run(Array.from({ length: 60 }, (_, i) => [i * 16, Math.max(1, 60 - i)] as [number, number]))).toEqual([1]);
  });
  it('잠깐 멈췄다 다시 굴리면 다음 칸으로, 위로 굴리면 위 칸으로 간다', () => {
    expect(run([[0, 100], [500, 100], [1000, -100]])).toEqual([1, 1, -1]);
  });
  it('아주 작은 흔들림은 무시한다', () => {
    expect(run([[0, 3], [10, -2], [20, 4]])).toEqual([]);
  });
});
