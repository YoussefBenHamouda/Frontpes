import { useId, type ChangeEvent, type ReactNode } from 'react';
import { cn } from '@/lib/cn';

const CONTROL =
  'w-full rounded-lg border border-line bg-surface px-3 text-sm text-ink placeholder:text-ink-subtle shadow-card ' +
  'transition-[border-color,box-shadow] hover:border-line-strong focus-field disabled:opacity-60';

interface FieldProps {
  readonly label: string;
  readonly hint?: string;
  readonly error?: string | null;
  readonly children: (ids: { readonly id: string; readonly describedBy: string | undefined; readonly invalid: boolean }) => ReactNode;
  readonly className?: string;
}

export function Field({ label, hint, error, children, className }: FieldProps) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const hasError = error !== undefined && error !== null && error !== '';
  const describedBy = [hint !== undefined ? hintId : null, hasError ? errorId : null].filter((v): v is string => v !== null).join(' ');
  return (
    <div className={cn('flex min-w-0 flex-col gap-1.5', className)}>
      <label htmlFor={id} className="text-sm font-medium text-ink">
        {label}
      </label>
      {children({ id, describedBy: describedBy === '' ? undefined : describedBy, invalid: hasError })}
      {hint !== undefined && (
        <p id={hintId} className="text-xs text-ink-muted">
          {hint}
        </p>
      )}
      {hasError && (
        <p id={errorId} className="text-xs font-medium text-danger-ink" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

interface SelectProps<T extends string> {
  readonly id: string;
  readonly value: T;
  readonly options: readonly { readonly value: T; readonly label: string }[];
  readonly onChange: (value: T) => void;
  readonly describedBy?: string;
  readonly className?: string;
  readonly ariaLabel?: string;
}

export function Select<T extends string>({ id, value, options, onChange, describedBy, className, ariaLabel }: SelectProps<T>) {
  const handle = (event: ChangeEvent<HTMLSelectElement>) => {
    const next = options.find((option) => option.value === event.target.value);
    if (next !== undefined) onChange(next.value);
  };
  return (
    <select
      id={id}
      value={value}
      onChange={handle}
      aria-describedby={describedBy}
      aria-label={ariaLabel}
      className={cn(CONTROL, 'min-h-11 cursor-pointer pe-8', className)}
    >
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

interface TextAreaProps {
  readonly id: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly placeholder?: string;
  readonly rows?: number;
  readonly maxLength?: number;
  readonly describedBy?: string;
  readonly invalid?: boolean;
  readonly required?: boolean;
}

export function TextArea({ id, value, onChange, placeholder, rows = 4, maxLength, describedBy, invalid = false, required = false }: TextAreaProps) {
  return (
    <textarea
      id={id}
      value={value}
      rows={rows}
      maxLength={maxLength}
      placeholder={placeholder}
      required={required}
      aria-invalid={invalid}
      aria-describedby={describedBy}
      onChange={(event: ChangeEvent<HTMLTextAreaElement>) => onChange(event.target.value)}
      className={cn(CONTROL, 'min-h-24 resize-y py-2.5 leading-relaxed', invalid && 'border-danger hover:border-danger')}
    />
  );
}

interface TextInputProps {
  readonly id?: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly placeholder?: string;
  readonly type?: 'text' | 'search' | 'date';
  readonly describedBy?: string;
  readonly ariaLabel?: string;
  readonly className?: string;
}

export function TextInput({ id, value, onChange, placeholder, type = 'text', describedBy, ariaLabel, className }: TextInputProps) {
  return (
    <input
      id={id}
      type={type}
      value={value}
      placeholder={placeholder}
      aria-label={ariaLabel}
      aria-describedby={describedBy}
      onChange={(event: ChangeEvent<HTMLInputElement>) => onChange(event.target.value)}
      className={cn(CONTROL, 'min-h-11', className)}
    />
  );
}

interface SwitchProps {
  readonly checked: boolean;
  readonly onChange: (checked: boolean) => void;
  readonly label: string;
  readonly description?: string;
}

export function Switch({ checked, onChange, label, description }: SwitchProps) {
  const id = useId();
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="min-w-0">
        <label htmlFor={id} className="text-sm font-medium text-ink">
          {label}
        </label>
        {description !== undefined && <p className="text-xs text-ink-muted">{description}</p>}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className="group inline-flex min-h-11 min-w-12 shrink-0 items-center justify-center rounded-full focus-ring"
      >
        <span
          aria-hidden="true"
          className={cn(
            'relative inline-flex h-7 w-12 items-center rounded-full border transition-colors duration-200',
            checked ? 'border-primary bg-primary' : 'border-line-strong bg-surface-sunken',
          )}
        >
          <span
            className={cn(
              'inline-block size-5 rounded-full bg-surface shadow-raised transition-transform duration-300 ease-fluid',
              checked ? 'translate-x-6 rtl:-translate-x-6' : 'translate-x-1 rtl:-translate-x-1',
            )}
          />
        </span>
      </button>
    </div>
  );
}

interface SegmentedProps<T extends string> {
  readonly value: T;
  readonly options: readonly { readonly value: T; readonly label: string }[];
  readonly onChange: (value: T) => void;
  readonly ariaLabel: string;
  readonly className?: string;
}

/** Single-choice segmented control (radiogroup semantics, arrow-key navigation). */
export function Segmented<T extends string>({ value, options, onChange, ariaLabel, className }: SegmentedProps<T>) {
  const move = (direction: 1 | -1) => {
    const index = options.findIndex((option) => option.value === value);
    const next = options[(index + direction + options.length) % options.length];
    if (next !== undefined) onChange(next.value);
  };
  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={cn('inline-flex max-w-full gap-0.5 overflow-x-auto rounded-[0.625rem] border border-line bg-surface-muted p-0.5 scrollbar-none', className)}
      onKeyDown={(event) => {
        if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
          event.preventDefault();
          move(1);
        } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
          event.preventDefault();
          move(-1);
        }
      }}
    >
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(option.value)}
            className={cn(
              'min-h-9 shrink-0 whitespace-nowrap rounded-lg border px-3 text-[0.8125rem] font-medium tabular-nums transition-colors focus-ring max-md:min-h-11 max-md:min-w-11',
              selected ? 'border-line bg-surface text-ink shadow-card' : 'border-transparent text-ink-muted hover:text-ink',
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
