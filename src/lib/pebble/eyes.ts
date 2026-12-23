/**
 * 돌멩이 눈 움직임 계산 (순수 함수). 사용자가 준 LiveOrb 코드의 방식과 값을 그대로 따른다.
 *  - 손가락·마우스를 따라보다가, 3초 동안 움직임이 없으면 스스로 두리번거린다(가끔 다시 정면).
 *  - 2.2~6초마다 한 번 깜빡인다. 몸은 가만히 있고 눈만 움직인다.
 */
export interface Gaze { x: number; y: number }

/** 포인터가 멈춘 뒤 혼자 두리번거리기까지 */
export const IDLE_MS = 3000;
export const REST_LOOK: Readonly<Gaze> = { x: 0, y: 0.08 };

const EASE_FOLLOW = 0.16;
const EASE_GLANCE = 0.1;

export interface EyeState {
  /** 지금 보는 쪽 (-1~1, y는 위가 +) */
  look: Gaze;
  /** 혼자 있을 때 보려는 쪽 */
  glance: Gaze;
  /** 움직인 시간(ms). 화면에 보일 때만 흐른다. */
  clock: number;
  nextGlance: number;
  nextBlink: number;
  blinkAt: number;
}

type Random = () => number;

export function createEyeState(random: Random = Math.random): EyeState {
  return {
    look: { ...REST_LOOK },
    glance: { ...REST_LOOK },
    clock: 0,
    nextGlance: 600 + random() * 900,
    nextBlink: 1800 + random() * 2400,
    blinkAt: -10_000,
  };
}

/** 깜빡임이 시작된 뒤 지난 ms → 감긴 정도 0~1 */
export function blinkAmount(ms: number): number {
  if (ms < 0) return 0;
  if (ms < 55) return ms / 55;
  if (ms < 100) return 1;
  if (ms < 180) return 1 - (ms - 100) / 80;
  return 0;
}

/** 한 프레임만큼 눈을 움직인다. `target`은 따라볼 곳(없으면 혼자 두리번). 감긴 정도 0~1을 돌려준다. */
export function stepEyes(state: EyeState, elapsed: number, target: Gaze | null, random: Random = Math.random): number {
  state.clock += Math.min(50, Math.max(0, elapsed));
  if (!target && state.clock >= state.nextGlance) {
    const back = random() < 0.3;
    state.glance = back ? { ...REST_LOOK } : { x: (random() * 2 - 1) * 0.8, y: (random() * 2 - 1) * 0.5 };
    state.nextGlance = state.clock + 900 + random() * 2100;
  }
  const goal = target ?? state.glance;
  const ease = target ? EASE_FOLLOW : EASE_GLANCE;
  state.look.x += (goal.x - state.look.x) * ease;
  state.look.y += (goal.y - state.look.y) * ease;
  if (state.clock >= state.nextBlink) {
    state.blinkAt = state.clock;
    state.nextBlink = state.clock + 2200 + random() * 3800;
  }
  return blinkAmount(state.clock - state.blinkAt);
}

const clamp = (v: number) => Math.max(-1, Math.min(1, v));

/** 화면 위 포인터 자리 → 보는 쪽. 작은 돌멩이도 너무 홱 돌아보지 않게 최소 거리를 둔다. */
export function gazeToward(pointer: Gaze, box: { left: number; top: number; width: number; height: number }): Gaze {
  const reach = Math.max(140, box.width * 1.6);
  return {
    x: clamp((pointer.x - (box.left + box.width / 2)) / reach),
    y: clamp((box.top + box.height * 0.6 - pointer.y) / reach),
  };
}
