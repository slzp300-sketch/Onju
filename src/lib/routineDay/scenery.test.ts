import { describe, expect, it } from 'vitest';
import { RIDGE_SHAPES, ridgeColors, trailPath } from './scenery';

const points = (d: string) => d.replace(/[MZ]/g, '').split('L').map(p => p.split(' ').map(Number));

describe('능선과 오솔길 그림', () => {
  it('언덕 네 겹은 뒤에서 앞으로 갈수록 낮고, 칸 너비를 다 채운다', () => {
    expect(RIDGE_SHAPES).toHaveLength(4);
    const tops = RIDGE_SHAPES.map(r => Math.min(...points(r.d).map(p => p[1])));
    expect([...tops].sort((a, b) => a - b)).toEqual(tops);
    for (const r of RIDGE_SHAPES) expect(Math.max(...points(r.d).map(p => p[0]))).toBe(390);
  });

  it('언덕 색은 앞으로 올수록 진하고, 어두운 하늘에서는 어느 시간대든 밤 색을 쓴다', () => {
    const red = (c: string) => Number(c.match(/\d+/)![0]);
    const day = ridgeColors('am', [248, 233, 225], false).map(c => red(c.top));
    expect([...day].sort((a, b) => b - a)).toEqual(day);
    expect(ridgeColors('am', [26, 28, 44], true)).toEqual(ridgeColors('night', [26, 28, 44], true));
  });

  it('오솔길은 멀리서 가늘고 앞으로 올수록 넓으며, 지나온 길은 전체 길 위에 겹친다', () => {
    const p = points(trailPath(1000));
    const n = p.length / 2;
    const width = (i: number) => p[2 * n - 1 - i][0] - p[i][0];
    expect(width(0)).toBeLessThan(3);
    expect(width(n - 1)).toBeGreaterThan(15);
    const whole = points(trailPath(1600));
    expect(whole.slice(0, n)).toEqual(p.slice(0, n));
  });
});
