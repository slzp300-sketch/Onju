import type { ReactNode } from 'react';
import { cn } from '../../lib/cn';

interface SegmentItem<T extends string> {
  value: T;
  label: ReactNode;
}

interface SegmentedControlProps<T extends string> {
  value: T;
  onChange: (value: T) => void;
  items: readonly SegmentItem<T>[];
  label: string;
  variant?: 'segmented' | 'pills' | 'underline';
  className?: string;
}

const containerClasses = {
  // 시안: 알약 트랙 위 먹색 알약이 선택 표시
  segmented: 'flex rounded-full bg-[rgba(45,44,41,0.06)] p-1',
  pills: 'flex flex-wrap gap-2',
  underline: 'flex gap-1 rounded-full p-1',
};

const itemClasses = {
  segmented: 'min-h-10 flex-1 rounded-full px-3 py-2 text-[13.5px] font-semibold data-[active=true]:bg-primary data-[active=true]:text-white',
  pills: 'min-h-11 rounded-full bg-fill px-3.5 py-1.5 text-[13.5px] font-semibold data-[active=true]:bg-primary data-[active=true]:text-white',
  underline: 'relative min-h-10 flex-1 rounded-full px-3 py-2 text-[13.5px] font-semibold data-[active=true]:bg-primary data-[active=true]:text-white',
};

export default function SegmentedControl<T extends string>({
  value, onChange, items, label, variant = 'underline', className,
}: SegmentedControlProps<T>) {
  return (
    <div role="tablist" aria-label={label} className={cn(containerClasses[variant], className)}>
      {items.map((item, index) => {
        const active = value === item.value;
        return (
          <button
            key={item.value}
            type="button"
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            data-active={active}
            onClick={() => onChange(item.value)}
            onKeyDown={event => {
              const next = event.key === 'ArrowRight' ? (index + 1) % items.length
                : event.key === 'ArrowLeft' ? (index + items.length - 1) % items.length
                : event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : null;
              if (next === null) return;
              event.preventDefault();
              onChange(items[next].value);
              event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
            }}
            className={cn(
              'transition-[color,background-color,border-color,box-shadow] duration-[var(--motion-fast)] ease-[var(--ease-standard)]',
              'min-w-0 text-label-alt focus-visible:outline-none focus-visible:shadow-[var(--focus-ring)]',
              itemClasses[variant],
            )}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
