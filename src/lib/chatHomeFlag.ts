/**
 * 대화형 홈(온주 탭) 기능 스위치.
 *
 * 아직 실제 AI가 연결되지 않아 대화 홈은 예시 응답만 보여 준다. 그래서 운영에서는 기본으로 꺼 두고
 * 지금의 홈(루틴 체크 화면)을 첫 화면으로 유지한다. 켜는 방법은 두 가지다.
 * - 빌드 환경 변수 `VITE_CHAT_HOME=on` (미리보기 배포 등)
 * - 이 기기에서만: 주소 끝에 `?preview=chat-home`을 붙여 한 번 열기 (`?preview=off`로 끔)
 */
const STORAGE_KEY = 'onju-preview:chat-home';

function readQueryToggle(): void {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  const value = url.searchParams.get('preview');
  if (value !== 'chat-home' && value !== 'off') return;
  try {
    if (value === 'chat-home') window.localStorage.setItem(STORAGE_KEY, '1');
    else window.localStorage.removeItem(STORAGE_KEY);
  } catch { /* 저장소를 못 쓰면 이번 방문에만 적용되지 않는다 */ }
  url.searchParams.delete('preview');
  window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
}

function compute(): boolean {
  if (import.meta.env.VITE_CHAT_HOME === 'on') return true;
  readQueryToggle();
  try { return window.localStorage.getItem(STORAGE_KEY) === '1'; } catch { return false; }
}

let cached: boolean | null = null;

/** 대화 홈이 켜져 있는지. 앱을 연 동안에는 같은 값을 쓴다(바꾸면 새로고침 뒤 반영). */
export function isChatHomeEnabled(): boolean {
  if (cached === null) cached = compute();
  return cached;
}

/** 루틴 체크 화면(기존 홈)의 경로. 대화 홈이 꺼져 있으면 지금처럼 `/`다. */
export function routineHomePath(): string {
  return isChatHomeEnabled() ? '/routine' : '/';
}
