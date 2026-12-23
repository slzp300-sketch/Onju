import { memo, useId } from 'react';
import { RIDGE_SHAPES, trailPath, type RidgeColor } from '../../lib/routineDay/scenery';

/** SVG url(#…)에 넣어도 안전한 id */
function useSvgId() {
  return `rd${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
}

/** 겹겹의 언덕. 해·달 위에 그려서 해·달이 능선 뒤로 뜨고 진다. */
export function Hills({ colors }: { colors: RidgeColor[] }) {
  const id = useSvgId();
  return (
    <svg className="rd-land" viewBox="0 0 390 1000" preserveAspectRatio="none" aria-hidden="true">
      {RIDGE_SHAPES.map((r, i) => (
        <g key={i}>
          <linearGradient id={`${id}${i}`} gradientUnits="userSpaceOnUse" x1="0" y1={r.y1} x2="0" y2={r.y2}>
            <stop offset="0" style={{ stopColor: colors[i].top }} />
            <stop offset="1" style={{ stopColor: colors[i].foot }} />
          </linearGradient>
          <path d={r.d} fill={`url(#${id}${i})`} />
        </g>
      ))}
    </svg>
  );
}

const TRAIL = trailPath(1600);
const TRAIL_SHADOW = trailPath(1600, 1.5);
const WALKED = trailPath(1000);

/** 언덕 사이 오솔길. walked = 지나온 만큼(0~1)은 연두색. */
export const Trail = memo(function Trail({ walked, dark, moonAbove }: { walked: number; dark: boolean; moonAbove: boolean }) {
  const id = useSvgId();
  const road = dark ? ['#6F7391', '#8A8EA8'] : ['#FFFBF2', '#FFFEFB'];
  const done = dark ? ['#9DB75F', '#9DCB3E'] : ['#BBD380', '#9DCB3E'];
  const shade = dark ? '#05060D' : '#5D6A4C';
  const fade = (id2: string, [far, near]: string[]) => (
    <linearGradient id={id2} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="1000">
      <stop offset="0" stopColor={far} stopOpacity="0" />
      <stop offset="0.16" stopColor={far} stopOpacity="0.85" />
      <stop offset="1" stopColor={near} />
    </linearGradient>
  );
  return (
    <i className={`rd-trk${moonAbove ? ' is-under-moon' : ''}`} aria-hidden="true">
      <svg viewBox="0 0 44 1000" preserveAspectRatio="none">
        {fade(`${id}r`, road)}
        <linearGradient id={`${id}s`} gradientUnits="userSpaceOnUse" x1="0" y1="150" x2="0" y2="450">
          <stop offset="0" stopColor={shade} stopOpacity="0" /><stop offset="1" stopColor={shade} />
        </linearGradient>
        <filter id={`${id}f`} x="-60%" y="-5%" width="220%" height="110%"><feGaussianBlur stdDeviation="3.5 7" /></filter>
        <path d={TRAIL_SHADOW} fill={`url(#${id}s)`} opacity={dark ? 0.4 : 0.2} filter={`url(#${id}f)`} transform="translate(1 4)" />
        <path d={TRAIL} fill={`url(#${id}r)`} />
      </svg>
      <u style={{ clipPath: `inset(0 0 ${((1 - walked) * 100).toFixed(2)}% 0)` }}>
        <svg viewBox="0 0 44 1000" preserveAspectRatio="none">
          {fade(`${id}d`, done)}
          <path d={WALKED} fill={`url(#${id}d)`} />
        </svg>
      </u>
    </i>
  );
});

/** 테두리 없이 빛이 번지는 해 */
export function Sun({ color }: { color: string }) {
  const id = useSvgId();
  return (
    <svg width="420" height="420" viewBox="0 0 420 420">
      <radialGradient id={`${id}h`}>
        <stop offset="0.1" stopColor="#FFF6E0" stopOpacity="0.95" /><stop offset="0.3" stopColor={color} stopOpacity="0.32" />
        <stop offset="0.62" stopColor={color} stopOpacity="0.1" /><stop offset="1" stopColor={color} stopOpacity="0" />
      </radialGradient>
      <radialGradient id={`${id}b`} cx="0.5" cy="0.38" r="0.7">
        <stop offset="0" stopColor="#FFFEFA" /><stop offset="0.6" stopColor="#FFF5DC" /><stop offset="1" stopColor={color} />
      </radialGradient>
      <circle cx="210" cy="210" r="205" fill={`url(#${id}h)`} />
      <circle cx="210" cy="210" r="30" fill={`url(#${id}b)`} />
    </svg>
  );
}

/** 달 표면의 어두운 무늬: 가운데에서 떨어진 자리, 반지름, 기울기 */
const MARIA = [[-10, -9, 9, 8, -20], [5, -11, 7, 5.5, 14], [12, -3, 5, 6.5, 10], [-14, 5, 7, 10, 8], [-4, 9, 6, 4.5, -10], [18, 7, 3, 4, 0], [2, 21, 2.2, 2.2, 0]];

/** 표면 무늬와 부드러운 그늘이 있는 달 (반지름 30으로 그리고 CSS 크기로 맞춘다) */
export const Moon = memo(function Moon() {
  const id = useSvgId();
  return (
    <svg viewBox="-120 -120 240 240">
      <radialGradient id={`${id}h`}>
        <stop offset="0.2" stopColor="#D5DCFF" stopOpacity="0.36" /><stop offset="0.5" stopColor="#D5DCFF" stopOpacity="0.1" /><stop offset="1" stopColor="#D5DCFF" stopOpacity="0" />
      </radialGradient>
      <radialGradient id={`${id}b`} cx="0.42" cy="0.4" r="0.62">
        <stop offset="0" stopColor="#FFFDF4" /><stop offset="0.7" stopColor="#F0EBDC" /><stop offset="1" stopColor="#CFC9BC" />
      </radialGradient>
      <filter id={`${id}f`} x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="1.5" /></filter>
      <filter id={`${id}t`} x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="9" /></filter>
      <clipPath id={`${id}c`}><circle r="30" /></clipPath>
      <mask id={`${id}m`} maskUnits="userSpaceOnUse" x="-120" y="-120" width="240" height="240">
        <rect x="-120" y="-120" width="240" height="240" fill="#fff" />
        <circle cx="48.6" cy="-20.4" r="30.6" fill="#000" filter={`url(#${id}t)`} />
      </mask>
      <circle r="120" fill={`url(#${id}h)`} />
      <circle r="30" fill="#262B40" opacity="0.9" />
      <g clipPath={`url(#${id}c)`}>
        <g mask={`url(#${id}m)`}>
          <circle r="30" fill={`url(#${id}b)`} />
          <g filter={`url(#${id}f)`} fill="#B9B4AD" opacity="0.72">
            {MARIA.map(([x, y, rx, ry, turn]) => <ellipse key={`${x},${y}`} cx={x} cy={y} rx={rx} ry={ry} transform={`rotate(${turn} ${x} ${y})`} />)}
          </g>
        </g>
      </g>
    </svg>
  );
});
