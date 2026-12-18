import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, CheckCircle2, Info, X } from '../../icons';
import { useToastStore, type ToastType } from '../../store/toastStore';

const ICON: Record<ToastType, React.ElementType> = {
  error: AlertCircle,
  success: CheckCircle2,
  info: Info,
};

// 시안: 먹색 알약 알림. 앞의 동그라미 색으로 종류를 구분한다(연두 = 완료, 빨강 = 오류, 회색 = 안내)
const ICON_STYLE: Record<ToastType, string> = {
  error: 'bg-negative text-white',
  success: 'bg-accent text-primary',
  info: 'bg-white/20 text-white',
};

export default function ToastHost() {
  const toasts = useToastStore(s => s.toasts);
  const dismiss = useToastStore(s => s.dismiss);

  return (
    <div
      className="fixed left-0 right-0 z-[var(--z-toast)] flex flex-col items-center gap-2 px-4 max-w-md mx-auto pointer-events-none"
      style={{ bottom: 'calc(6rem + var(--keyboard-inset, 0px) + var(--app-safe-bottom))' }}
    >
      <AnimatePresence>
        {toasts.map(t => {
          const Icon = ICON[t.type];
          return (
            <motion.div
              key={t.id}
              layout
              initial={{ opacity: 0, y: 16, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.96 }}
              transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
              onClick={() => dismiss(t.id)}
              role={t.type === 'error' ? 'alert' : 'status'}
              aria-live={t.type === 'error' ? 'assertive' : 'polite'}
              className="pointer-events-auto cursor-pointer max-w-full min-h-11 flex items-center gap-2.5 rounded-full bg-primary py-2 pl-2 pr-4 text-white shadow-overlay"
            >
              <span className={`flex h-[26px] w-[26px] flex-shrink-0 items-center justify-center rounded-full ${ICON_STYLE[t.type]}`}>
                <Icon size={16} strokeWidth={2.4} aria-hidden />
              </span>
              <span className="flex-1 text-[13.5px] font-semibold leading-snug">{t.message}</span>
              <X size={14} className="flex-shrink-0 opacity-60" aria-hidden />
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
