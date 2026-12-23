/**
 * 루틴 화면 "C 능선" 그림 계산 (2026-12-23 사용자 확정 시안). 겹겹의 언덕과 그 사이 오솔길의 모양·색.
 * 순수 함수만 둔다. 세로는 0~1000으로 그리고 화면에서 칸 높이에 맞춰 늘린다.
 */
import { mixRgb, rgb, type Period, type Rgb } from './periods';

/** 언덕 한 겹: 능선 높이(0~1000), 출렁임, 모양 씨앗, 진하기. 뒤에서 앞 순서. */
const RIDGES = [
  { y: 300, amp: 34, seed: 11, depth: 0.1 },
  { y: 420, amp: 40, seed: 29, depth: 0.19 },
  { y: 560, amp: 36, seed: 53, depth: 0.3 },
  { y: 700, amp: 30, seed: 97, depth: 0.44 },
] as const;

/** 하늘색에 섞는 언덕 색 */
const HILL: Record<Period, Rgb> = { am: [112, 146, 128], noon: [142, 176, 88], ev: [104, 78, 98], night: [11, 13, 24] };

function seeded(seed: number) {
  let s = seed;
  return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
}

function ridgePath(y: number, amp: number, seed: number): string {
  const next = seeded(seed);
  const [a, b, c] = [next() * 6, next() * 6, next() * 6];
  let d = `M0 1000L0 ${y}`;
  for (let x = 0; x <= 390; x += 6) {
    d += `L${x} ${(y + amp * (Math.sin(x / 78 + a) * 0.6 + Math.sin(x / 37 + b) * 0.28 + Math.sin(x / 17 + c) * 0.08)).toFixed(1)}`;
  }
  return `${d}L390 1000Z`;
}

/** 언덕 모양 (가로 390 × 세로 1000 기준). 색과 달리 시각이 바뀌어도 그대로다. */
export const RIDGE_SHAPES = RIDGES.map(r => ({ d: ridgePath(r.y, r.amp, r.seed), y1: r.y - r.amp, y2: r.y + 190 }));

export interface RidgeColor { top: string; foot: string }

/** 언덕 색: 그 칸 하늘의 아래쪽 색에서 이어지고, 앞 언덕일수록 진하다. */
export function ridgeColors(period: Period, skyBottom: Rgb, dark: boolean): RidgeColor[] {
  const hill = dark ? HILL.night : HILL[period];
  return RIDGES.map(({ depth }) => ({
    top: rgb(mixRgb(skyBottom, hill, dark ? depth * 1.5 : depth)),
    foot: rgb(mixRgb(skyBottom, hill, dark ? depth : depth * 0.35)),
  }));
}

/**
 * 멀리서 가늘게 시작해 앞으로 올수록 넓어지는 굽은 오솔길 (가로 44px, 세로 1000 = 길 전체 높이).
 * end > 1000 이면 길이 아래 메뉴 뒤까지 이어진다.
 */
export function trailPath(end: number, grow = 0): string {
  const left: string[] = [];
  const right: string[] = [];
  const steps = Math.round(end / 12.5);
  for (let i = 0; i <= steps; i++) {
    const y = (i / steps) * end;
    const t = y / 1000;
    const half = 1.2 + 7.5 * Math.pow(t, 1.25) + grow;
    const cx = 22 + Math.sin(t * Math.PI * 3.4 + 0.2) * (3 + 9 * t);
    left.push(`${(cx - half).toFixed(1)} ${y.toFixed(1)}`);
    right.unshift(`${(cx + half).toFixed(1)} ${y.toFixed(1)}`);
  }
  return `M${left.join('L')}L${right.join('L')}Z`;
}
