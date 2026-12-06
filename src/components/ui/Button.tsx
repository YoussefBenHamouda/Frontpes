import type { MouseEvent, ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { LoaderCircle } from 'lucide-react';
import { cn } from '@/lib/cn';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'success';
type Size = 'sm' | 'md';

/** Colour is reserved for intent: one solid primary per view, neutrals elsewhere. */
const VARIANTS: Readonly<Record<Variant, string>> = {
  primary: 'bg-primary text-primary-fg border border-transparent shadow-card hover:bg-primary-hover active:bg-primary-press',
  secondary: 'bg-surface text-ink border border-line shadow-card hover:border-line-strong hover:bg-surface-hover',
  ghost: 'bg-transparent text-ink-muted border border-transparent hover:bg-surface-hover hover:text-ink',
  danger: 'bg-danger text-danger-fg border border-transparent shadow-card hover:brightness-95',
  success: 'bg-success text-success-fg border border-transparent shadow-card hover:brightness-95',
};

const SIZES: Readonly<Record<Size, string>> = {
  sm: 'min-h-9 px-3 text-[0.8125rem] gap-1.5 max-md:min-h-11',
  md: 'min-h-11 px-4 text-sm gap-2',
};

const BASE =
  'inline-flex select-none items-center justify-center rounded-lg font-medium tracking-[-0.005em] focus-ring ' +
  'transition-[background-color,border-color,color,box-shadow,transform,filter] active:scale-[0.98] motion-reduce:active:scale-100 ' +
  'disabled:pointer-events-none disabled:opacity-50';

interface ButtonProps {
  readonly children: ReactNode;
  readonly onClick?: (event: MouseEvent<HTMLButtonElement>) => void;
  readonly type?: 'button' | 'submit';
  readonly variant?: Variant;
  readonly size?: Size;
  readonly icon?: LucideIcon;
  readonly disabled?: boolean;
  readonly loading?: boolean;
  readonly className?: string;
  readonly 'aria-pressed'?: boolean;
  readonly 'aria-describedby'?: string;
}

export function Button({
  children,
  onClick,
  type = 'button',
  variant = 'secondary',
  size = 'md',
  icon: Icon,
  disabled = false,
  loading = false,
  className,
  ...aria
}: ButtonProps) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled || loading}
      aria-busy={loading}
      className={cn(
        BASE,
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
      {...aria}
    >
      {loading ? (
        <LoaderCircle aria-hidden="true" className="size-4 animate-spin" />
      ) : (
        Icon !== undefined && <Icon aria-hidden="true" className="size-4 shrink-0" />
      )}
      {children}
    </button>
  );
}

interface IconButtonProps {
  readonly label: string;
  readonly icon: LucideIcon;
  readonly onClick: (event: MouseEvent<HTMLButtonElement>) => void;
  readonly className?: string;
  readonly disabled?: boolean;
  readonly pressed?: boolean;
  readonly 'aria-expanded'?: boolean;
  readonly 'aria-controls'?: string;
}

export function IconButton({ label, icon: Icon, onClick, className, disabled = false, pressed, ...aria }: IconButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      disabled={disabled}
      aria-pressed={pressed}
      className={cn(
        'inline-flex size-10 items-center justify-center rounded-lg border border-transparent text-ink-muted transition-colors',
        'hover:bg-surface-hover hover:text-ink focus-ring disabled:opacity-40 max-md:size-11',
        pressed === true && 'border-line bg-primary-soft text-primary',
        className,
      )}
      {...aria}
    >
      <Icon aria-hidden="true" className="size-[1.125rem]" strokeWidth={1.75} />
    </button>
  );
}
