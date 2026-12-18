import { forwardRef } from 'react';
import { motion, type HTMLMotionProps } from 'framer-motion';
import { cn } from '../../lib/cn';

type Variant = 'primary' | 'outlined' | 'assistive' | 'ghost' | 'danger';
type Size = 'sm' | 'md' | 'lg';

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-primary text-white hover:bg-primary-strong active:bg-primary-heavy disabled:opacity-[var(--disabled-opacity)]',
  outlined: 'bg-surface text-primary shadow-[inset_0_0_0_1px_rgba(45,44,41,0.16)] hover:bg-fill',
  assistive: 'bg-primary-soft text-label hover:bg-fill-strong',
  ghost: 'bg-transparent text-label-alt hover:bg-fill',
  danger: 'bg-negative text-white hover:opacity-90 disabled:opacity-[var(--disabled-opacity)]',
};

const SIZES: Record<Size, string> = {
  // 시안: 버튼은 모두 알약 모양, 글씨 15px 세미볼드
  lg: 'h-[var(--control-height-lg)] rounded-full px-6 text-[15px]',
  md: 'h-[var(--control-height-md)] rounded-full px-5 text-body2',
  sm: 'h-[var(--control-height-sm)] rounded-full px-3.5 text-label2',
};

interface ButtonProps extends HTMLMotionProps<'button'> {
  variant?: Variant;
  size?: Size;
  fullWidth?: boolean;
}

const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ variant = 'primary', size = 'lg', fullWidth, className, children, ...props }, ref) => (
    <motion.button
      ref={ref}
      whileTap={{ scale: 0.97 }}
      transition={{ duration: 0.14, ease: [0.2, 0, 0, 1] }}
      className={cn(
        'inline-flex min-h-11 items-center justify-center gap-1.5 font-semibold transition-colors duration-[var(--motion-fast)] ease-[var(--ease-standard)]',
        'disabled:cursor-not-allowed',
        SIZES[size],
        VARIANTS[variant],
        fullWidth && 'w-full',
        className,
      )}
      {...props}
    >
      {children}
    </motion.button>
  ),
);
Button.displayName = 'Button';
export default Button;
