import React from 'react';

interface PageToolbarProps {
  left?: React.ReactNode;
  right?: React.ReactNode;
  secondaryRow?: React.ReactNode;
  className?: string;
}

export const PageToolbar: React.FC<PageToolbarProps> = ({
  left,
  right,
  secondaryRow,
  className = '',
}) => {
  return (
    <div
      className={`border-b border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-background)] dark:bg-[#171D1B] px-3 sm:px-5 py-2.5 space-y-2.5 shrink-0 ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2 min-w-0 flex-1">{left}</div>
        {right && <div className="flex flex-wrap items-center gap-2 shrink-0">{right}</div>}
      </div>
      {secondaryRow && (
        <div className="pt-2 border-t border-[var(--md-sys-color-outline-variant)]/70">
          {secondaryRow}
        </div>
      )}
    </div>
  );
};
