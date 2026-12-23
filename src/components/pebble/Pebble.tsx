import { useEffect, useRef } from 'react';
import { IDLE_MS, REST_LOOK, createEyeState, gazeToward, stepEyes, type Gaze } from '../../lib/pebble/eyes';

/** calm = 눈을 뜬 기본 얼굴(눈이 움직일 수 있음) · happy = 웃는 눈 · closed = 감은 눈 */
type PebbleFace = 'calm' | 'happy' | 'closed';

// 확정 캐릭터 '미니 온주' 원본(Onju_Rest_Layers.svg)의 그림과 눈 자리를 그대로 쓴다.
const EYES = [{ x: 373.5, y: 497 }, { x: 592, y: 497 }] as const;
const EYE_RADIUS = 24;
/** 눈이 움직이는 폭 */
const RANGE = { x: 30, y: 18 };
const INK = '#28211E';
const MOSS = '#AACA35';

function eyeTransform(look: Gaze, blink: number): string {
  const sx = 1 - Math.abs(look.x) * 0.14;
  const sy = Math.max(0.1, 1 - blink * 0.9) * (1 - Math.abs(look.y) * 0.08);
  return `translate(${(look.x * RANGE.x).toFixed(1)} ${(-look.y * RANGE.y).toFixed(1)}) scale(${sx.toFixed(3)} ${sy.toFixed(3)})`;
}

const REST_TRANSFORM = eyeTransform(REST_LOOK, 0);

/** 온주 돌멩이. `live`면 눈이 손가락을 따라보고 두리번거리며 깜빡인다(화면에 보일 때만). */
export default function Pebble({ face = 'calm', live = false, className }: { face?: PebbleFace; live?: boolean; className?: string }) {
  const svgRef = useRef<SVGSVGElement>(null);
  const eyeRefs = useRef<(SVGCircleElement | null)[]>([]);
  const moving = live && face === 'calm';

  useEffect(() => {
    const svg = svgRef.current;
    if (!moving || !svg) return;
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');
    const state = createEyeState();
    let pointer: Gaze | null = null;
    let pointerAt = -Infinity;
    let onScreen = true;
    let last = 0;
    let raf = 0;

    const paint = (transform: string) => eyeRefs.current.forEach(eye => eye?.setAttribute('transform', transform));
    const canMove = () => onScreen && !reduce.matches && document.visibilityState !== 'hidden';
    const tick = (now: number) => {
      raf = 0;
      if (!canMove()) return;
      const following = pointer && now - pointerAt < IDLE_MS;
      const target = following && pointer ? gazeToward(pointer, svg.getBoundingClientRect()) : null;
      const blink = stepEyes(state, now - last, target);
      last = now;
      paint(eyeTransform(state.look, blink));
      raf = requestAnimationFrame(tick);
    };
    const wake = () => {
      if (reduce.matches) paint(REST_TRANSFORM);
      if (raf || !canMove()) return;
      last = performance.now();
      raf = requestAnimationFrame(tick);
    };
    const see = (x: number, y: number) => { pointer = { x, y }; pointerAt = performance.now(); };
    const onPointer = (e: PointerEvent) => see(e.clientX, e.clientY);
    // 손가락으로 스크롤하는 동안에는 pointermove가 끊기므로 touchmove도 본다
    const onTouch = (e: TouchEvent) => { const t = e.touches[0]; if (t) see(t.clientX, t.clientY); };

    const observer = typeof IntersectionObserver === 'undefined' ? null
      : new IntersectionObserver(entries => { onScreen = entries.at(-1)?.isIntersecting ?? true; wake(); });
    observer?.observe(svg);
    window.addEventListener('pointermove', onPointer, { passive: true });
    window.addEventListener('pointerdown', onPointer, { passive: true });
    window.addEventListener('touchmove', onTouch, { passive: true });
    document.addEventListener('visibilitychange', wake);
    reduce.addEventListener('change', wake);
    wake();
    return () => {
      cancelAnimationFrame(raf);
      observer?.disconnect();
      window.removeEventListener('pointermove', onPointer);
      window.removeEventListener('pointerdown', onPointer);
      window.removeEventListener('touchmove', onTouch);
      document.removeEventListener('visibilitychange', wake);
      reduce.removeEventListener('change', wake);
    };
  }, [moving]);

  return (
    <svg ref={svgRef} viewBox="145 165 663 548" className={className} aria-hidden="true" focusable="false">
      <path fill="#B8A89F" d="M145 570C145 524 166 497 190 452C211 415 220 391 263 357C292 333 349 291 382 275C421 254 456 251 505 273C535 285 639 298 702 352C740 386 748 423 764 454C786 496 808 521 808 571C808 648 747 713 668 713L285 713C203 713 145 647 145 570Z" />
      <path fill={MOSS} d="M505 273C545 284 649 298 704 343C744 375 757 415 764 454Q738 446 710 420Q703 412 695 416C658 433 614 414 590 376Q584 367 574 370C506 392 460 349 460 312C460 287 478 272 505 273Z" />
      <path fill={MOSS} d="M580 313L590 280Q594 264 575 260C539 256 520 235 514 216Q511 206 520 203C553 189 593 203 604 243C619 202 638 179 667 170Q701 159 735 176Q746 181 740 195C727 230 698 253 648 257Q626 258 619 284L608 320Z" />
      {EYES.map((eye, i) => (
        <g key={eye.x} transform={`translate(${eye.x} ${eye.y})`}>
          {face === 'calm'
            ? <circle ref={node => { eyeRefs.current[i] = node; }} r={EYE_RADIUS} fill={INK} transform={REST_TRANSFORM} />
            : <path d={face === 'happy' ? 'M-24 8Q0 -24 24 8' : 'M-23 0Q0 5 23 0'} fill="none" stroke={INK} strokeWidth={face === 'happy' ? 13 : 9} strokeLinecap="round" />}
        </g>
      ))}
      <path d="M451 548h63" fill="none" stroke={INK} strokeWidth="17" strokeLinecap="round" />
    </svg>
  );
}
