import React from 'react';
import { Loader2 } from 'lucide-react';

export type ButtonVariant =
  | 'primary'
  | 'filled'
  | 'secondary'
  | 'tonal'
  | 'outline'
  | 'outlined'
  | 'destructive'
  | 'ghost'
  | 'text'
  | 'elevated';

export type ButtonSize = 'sm' | 'md' | 'lg' | 'icon-sm' | 'icon-md';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  isLoading?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      children,
      variant = 'primary',
      size = 'md',
      isLoading = false,
      leftIcon,
      rightIcon,
      className = '',
      disabled,
      ...props
    },
    ref
  ) => {
    const hasExplicitDisplay = /(?:^|\s)(?:hidden|block|inline-block|inline|flex|inline-flex|grid|inline-grid)(?:\s|$)/.test(className);
    const baseStyles =
      `${hasExplicitDisplay ? '' : 'inline-flex '}items-center justify-center font-medium font-body transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00695C] dark:focus-visible:ring-[#80D5C4] focus-visible:ring-offset-2 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50 select-none cursor-pointer rounded-[var(--dp-radius-control)] relative overflow-hidden group`;

    const normalizedVariant: string =
      variant === 'filled' ? 'primary' :
      variant === 'outlined' ? 'outline' :
      variant === 'text' ? 'ghost' : variant;

    const variantStyles: Record<string, string> = {
      primary:
        'bg-[#00695C] hover:bg-[#005449] text-white shadow-xs dark:bg-[#80D5C4] dark:hover:bg-[#68c5b3] dark:text-[#003830]',
      secondary:
        'bg-[#F1F5F4] hover:bg-[#E2E8F0] text-[#0F172A] border border-[#E2E8F0] dark:bg-[#1E293B] dark:hover:bg-[#334155] dark:text-[#F1F5F9] dark:border-[#334155]',
      tonal:
        'bg-[#CCE8E1] hover:bg-[#b4ded5] text-[#00201B] dark:bg-[#004F46] dark:hover:bg-[#006155] dark:text-[#A3F2E4]',
      outline:
        'bg-transparent hover:bg-[#F8FAF9] text-[#0F172A] border border-[#94A3B8] dark:border-[#64748B] dark:text-[#F1F5F9] dark:hover:bg-[#161A19]',
      elevated:
        'bg-[#FFFFFF] dark:bg-[#161A19] text-[#00695C] dark:text-[#80D5C4] shadow-xs hover:shadow-sm border border-[#E2E8F0] dark:border-[#334155] hover:bg-[#F8FAF9]',
      destructive:
        'bg-[#BA1A1A] hover:bg-[#991515] text-white shadow-xs dark:bg-[#FFB4AB] dark:hover:bg-[#ffa095] dark:text-[#690005]',
      ghost:
        'bg-transparent hover:bg-[#F1F5F4] text-[#475569] hover:text-[#0F172A] dark:text-[#94A3B8] dark:hover:bg-[#1E293B] dark:hover:text-[#F1F5F9]'
    };

    const sizeStyles: Record<ButtonSize, string> = {
      sm: 'h-[var(--dp-control-height-sm)] px-3 text-xs rounded-[var(--dp-radius-control)] gap-1.5 min-w-[30px]',
      md: 'h-[var(--dp-control-height)] px-3.5 text-sm rounded-[var(--dp-radius-control)] gap-1.5 min-w-[36px]',
      lg: 'h-11 md:h-[calc(var(--dp-control-height)+4px)] px-5 text-sm rounded-[var(--dp-radius-control)] gap-2 min-w-[44px]',
      'icon-sm': 'h-[var(--dp-control-height-sm)] w-[var(--dp-control-height-sm)] rounded-[var(--dp-radius-control)] p-0 flex items-center justify-center',
      'icon-md': 'h-[var(--dp-control-height)] w-[var(--dp-control-height)] rounded-[var(--dp-radius-control)] p-0 min-h-[44px] min-w-[44px] md:min-h-[var(--dp-control-height)] md:min-w-[var(--dp-control-height)] flex items-center justify-center'
    };

    return (
      <button
        ref={ref}
        disabled={disabled || isLoading}
        className={`${baseStyles} ${variantStyles[normalizedVariant] || variantStyles.primary} ${sizeStyles[size]} ${className}`}
        {...props}
      >
        {/* Subtle M3 state layer overlay */}
        <span
          className="absolute inset-0 bg-current opacity-0 group-hover:opacity-[0.06] group-active:opacity-[0.12] transition-opacity pointer-events-none rounded-[var(--dp-radius-control)]"
          aria-hidden="true"
        />

        {isLoading ? (
          <Loader2 className="w-4 h-4 animate-spin text-current" />
        ) : (
          leftIcon && <span className="shrink-0 relative z-10">{leftIcon}</span>
        )}
        {children && <span className="relative z-10">{children}</span>}
        {!isLoading && rightIcon && <span className="shrink-0 relative z-10">{rightIcon}</span>}
      </button>
    );
  }
);

Button.displayName = 'Button';

