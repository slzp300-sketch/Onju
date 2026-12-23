import { describe, expect, it } from 'vitest';
import { REST_LOOK, blinkAmount, createEyeState, gazeToward, stepEyes } from './eyes';

const half = () => 0.5;

describe('돌멩이 눈', () => {
  it('포인터 쪽으로 서서히 따라본다', () => {
    const s = createEyeState(half);
    stepEyes(s, 16, { x: 1, y: 0 }, half);
    expect(s.look.x).toBeCloseTo(0.16);
    for (let i = 0; i < 60; i++) stepEyes(s, 16, { x: 1, y: 0 }, half);
    expect(s.look.x).toBeGreaterThan(0.99);
  });

  it('따라볼 곳이 없으면 스스로 다른 곳을 보고, 가끔 정면으로 돌아온다', () => {
    const s = createEyeState(half);
    const right = () => 0.9;
    for (let t = 0; t < 1100; t += 16) stepEyes(s, 16, null, right);
    expect(s.glance.x).toBeCloseTo(0.64);
    s.nextGlance = s.clock;
    stepEyes(s, 16, null, () => 0.1);
    expect(s.glance).toEqual(REST_LOOK);
  });

  it('깜빡임은 빠르게 감고 잠깐 멈췄다가 뜬다', () => {
    expect(blinkAmount(-1)).toBe(0);
    expect(blinkAmount(27.5)).toBeCloseTo(0.5);
    expect(blinkAmount(80)).toBe(1);
    expect(blinkAmount(140)).toBeCloseTo(0.5);
    expect(blinkAmount(200)).toBe(0);
  });

  it('화면이 오래 멈췄다 돌아와도 시간이 건너뛰지 않는다', () => {
    const s = createEyeState(half);
    stepEyes(s, 60_000, null, half);
    expect(s.clock).toBe(50);
  });

  it('아래쪽을 누르면 아래를 보고, 범위는 -1~1을 넘지 않는다', () => {
    const box = { left: 135, top: 40, width: 120, height: 100 };
    expect(gazeToward({ x: 195, y: 100 }, box)).toEqual({ x: 0, y: 0 });
    expect(gazeToward({ x: 5000, y: 5000 }, box)).toEqual({ x: 1, y: -1 });
  });
});
