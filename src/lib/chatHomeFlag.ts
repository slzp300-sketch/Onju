/**
 * 대화형 홈(온주 탭)과 새 디자인 아래 메뉴(루틴 · 통계 · 온주 · 소모임 · 마이) 스위치.
 *
 * 새 디자인 전용 기준 브랜치(`v2`)에서는 기본으로 켠다. 시안과 같은 5칸 메뉴와 새 루틴 화면(`/routine`)이
 * 바로 보이게 하려는 것이다. 운영(`main`)에 합치기 전에 대화 홈을 어떻게 내보낼지 다시 정한다.
 * 끄는 방법은 두 가지다.
 * - 빌드 환경 변수 `VITE_CHAT_HOME=off`
 * - 이 기기에서만: 주소 끝에 `?preview=off`를 붙여 한 번 열기 (`?preview=chat-home`으로 다시 켬)
 */
const STORAGE_KEY = 'onju-preview:chat-home';

function readQueryToggle(): void {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  const value = url.searchParams.get('preview');
  if (value !== 'chat-home' && value !== 'off') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, value === 'chat-home' ? '1' : '0');
  } catch { /* 저장소를 못 쓰면 이번 방문에만 적용되지 않는다 */ }
  url.searchParams.delete('preview');
  window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
}

function compute(): boolean {
  if (import.meta.env.VITE_CHAT_HOME === 'off') return false;
  if (import.meta.env.VITE_CHAT_HOME === 'on') return true;
  readQueryToggle();
  try { return window.localStorage.getItem(STORAGE_KEY) !== '0'; } catch { return true; }
}

let cached: boolean | null = null;

/** 대화 홈이 켜져 있는지. 앱을 연 동안에는 같은 값을 쓴다(바꾸면 새로고침 뒤 반영). */
export function isChatHomeEnabled(): boolean {
  if (cached === null) cached = compute();
  return cached;
}

/** 루틴 체크 화면의 경로. 대화 홈을 끄면 예전처럼 `/`다. */
export function routineHomePath(): string {
  return isChatHomeEnabled() ? '/routine' : '/';
}
