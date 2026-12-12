import React, { useState } from 'react';
import { BarChart3, Table2 } from 'lucide-react';

interface ChartFrameProps {
  title: string;
  subtitle?: string;
  isEmpty?: boolean;
  emptyTitle?: string;
  emptyReason?: string;
  tableView?: React.ReactNode;
  headerActions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

export const ChartFrame: React.FC<ChartFrameProps> = ({
  title,
  subtitle,
  isEmpty = false,
  emptyTitle = 'No activity recorded for this range',
  emptyReason = 'Records will populate automatically once calls, leads, or stage updates are captured.',
  tableView,
  headerActions,
  children,
  className = '',
}) => {
  const [mode, setMode] = useState<'chart' | 'table'>('chart');

  return (
    <section
      aria-label={title}
      className={`rounded-xl border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-background)] dark:bg-[#171D1B] p-4 sm:p-5 flex flex-col ${className}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2 pb-3 mb-3 border-b border-[var(--md-sys-color-outline-variant)]/70">
        <div className="min-w-0">
          <h2 className="text-sm font-bold text-[var(--md-sys-color-on-surface)] font-heading">
            {title}
          </h2>
          {subtitle && (
            <p className="text-xs text-[var(--md-sys-color-on-surface-variant)] mt-0.5">
              {subtitle}
            </p>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {headerActions}
          {tableView && !isEmpty && (
            <div
              role="group"
              aria-label={`${title} display format`}
              className="inline-flex items-center rounded-lg border border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] p-0.5"
            >
              <button
                type="button"
                aria-pressed={mode === 'chart'}
                onClick={() => setMode('chart')}
                className={`min-h-[32px] px-2.5 py-1 rounded-md text-[11px] font-semibold inline-flex items-center gap-1 transition-colors ${
                  mode === 'chart'
                    ? 'bg-[var(--md-sys-color-background)] dark:bg-[#202825] text-[var(--md-sys-color-primary)] shadow-xs'
                    : 'text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]'
                }`}
              >
                <BarChart3 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Chart</span>
              </button>
              <button
                type="button"
                aria-pressed={mode === 'table'}
                onClick={() => setMode('table')}
                className={`min-h-[32px] px-2.5 py-1 rounded-md text-[11px] font-semibold inline-flex items-center gap-1 transition-colors ${
                  mode === 'table'
                    ? 'bg-[var(--md-sys-color-background)] dark:bg-[#202825] text-[var(--md-sys-color-primary)] shadow-xs'
                    : 'text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]'
                }`}
              >
                <Table2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Table</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {isEmpty ? (
        <div className="flex-1 min-h-[180px] flex flex-col items-center justify-center text-center px-4 py-6 rounded-lg bg-[var(--md-sys-color-surface-container-low)] border border-dashed border-[var(--md-sys-color-outline-variant)]">
          <BarChart3
            className="w-6 h-6 text-[var(--md-sys-color-on-surface-variant)] mb-2"
            aria-hidden="true"
          />
          <p className="text-xs font-semibold text-[var(--md-sys-color-on-surface)]">
            {emptyTitle}
          </p>
          <p className="text-[11px] text-[var(--md-sys-color-on-surface-variant)] mt-1 max-w-sm">
            {emptyReason}
          </p>
        </div>
      ) : mode === 'table' && tableView ? (
        <div
          tabIndex={0}
          role="region"
          aria-label={`${title} data table`}
          className="overflow-x-auto"
        >
          {tableView}
        </div>
      ) : (
        <div className="flex-1 min-w-0">{children}</div>
      )}
    </section>
  );
};
