import React from 'react';
import { ShieldAlert, Lock } from 'lucide-react';

interface PermissionGuardUIProps {
  title: string;
  description: string;
  mode?: 'restricted' | 'readonly';
  action?: React.ReactNode;
  className?: string;
}

export const PermissionGuardUI: React.FC<PermissionGuardUIProps> = ({
  title,
  description,
  mode = 'restricted',
  action,
  className = '',
}) => {
  const isReadOnly = mode === 'readonly';

  return (
    <div
      role="region"
      aria-label={title}
      className={`rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-background)] dark:bg-[#171D1B] p-4 sm:p-5 flex items-start gap-3 ${className}`}
    >
      <div
        className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
          isReadOnly
            ? 'bg-[var(--md-sys-color-surface-container)] text-[var(--md-sys-color-on-surface-variant)]'
            : 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
        }`}
      >
        {isReadOnly ? (
          <Lock className="w-4 h-4" aria-hidden="true" />
        ) : (
          <ShieldAlert className="w-4 h-4" aria-hidden="true" />
        )}
      </div>
      <div className="min-w-0 flex-1 space-y-1">
        <h2 className="text-sm font-bold text-[var(--md-sys-color-on-surface)]">{title}</h2>
        <p className="text-xs text-[var(--md-sys-color-on-surface-variant)] leading-relaxed">
          {description}
        </p>
        {action && <div className="pt-2">{action}</div>}
      </div>
    </div>
  );
};
