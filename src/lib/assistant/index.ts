import { createSampleAssistant } from './sampleAssistant';
import type { OnjuAssistant } from './types';

let instance: OnjuAssistant | null = null;

/**
 * 대화 화면이 쓰는 비서. 실제 AI를 연결할 때는 이 함수가 돌려주는 구현만 바꾼다.
 * (지금은 유료 API를 부르지 않는 예시 응답)
 */
export function getAssistant(): OnjuAssistant {
  if (!instance) instance = createSampleAssistant();
  return instance;
}
