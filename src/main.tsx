import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Capacitor } from '@capacitor/core'
// 프리텐다드(SIL OFL 1.1) — 앱에 포함. 글자 범위별로 나뉜 파일이라 화면에 쓰인 글자 묶음만 내려받는다
import 'pretendard/dist/web/variable/pretendardvariable-dynamic-subset.css'
import './index.css'
import App from './App.tsx'
import ErrorBoundary from './components/ui/ErrorBoundary.tsx'

// 네이티브 WebView에서는 SW가 구버전 번들을 캐시해 업데이트를 막는다 — 웹에서만 등록
if (!Capacitor.isNativePlatform()) {
  void import('virtual:pwa-register').then(({ registerSW }) => registerSW({ immediate: true }))
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)
