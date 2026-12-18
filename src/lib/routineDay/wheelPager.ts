/**
 * PC 마우스 휠·터치패드로 네 칸을 한 칸씩 넘기는 규칙.
 *
 * 휠 한 번(또는 Windows의 부드러운 스크롤처럼 잘게 나뉘어 들어오는 이벤트 묶음, 터치패드의 관성 스크롤)을
 * 하나의 "굴림"으로 보고, 굴림 하나에 딱 한 칸만 넘긴다. 이벤트가 GAP_MS 넘게 끊겨야 다음 굴림으로 친다.
 * 그래서 빠르게 여러 번 굴려도 칸을 건너뛰지 않고, 한 번 굴리면 첫 이벤트에서 바로 넘어간다.
 */
const GAP_MS = 220;
const THRESHOLD_PX = 24;

export interface WheelPager {
  /** 휠 이벤트 하나를 받아 넘길 방향을 돌려준다: 1 아래 칸, -1 위 칸, 0 그대로 */
  step(deltaY: number, deltaMode: number, now: number, pageHeight: number): -1 | 0 | 1;
}

export function createWheelPager(): WheelPager {
  let last = -Infinity;
  let sum = 0;
  let used = false;
  return {
    step(deltaY, deltaMode, now, pageHeight) {
      if (now - last > GAP_MS) { sum = 0; used = false; }
      last = now;
      if (used) return 0;
      sum += deltaMode === 1 ? deltaY * 16 : deltaMode === 2 ? deltaY * pageHeight : deltaY;
      if (Math.abs(sum) < THRESHOLD_PX) return 0;
      used = true;
      return sum > 0 ? 1 : -1;
    },
  };
}
