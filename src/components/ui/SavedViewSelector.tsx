import React from 'react';

export interface SavedViewOption<T extends string = string> {
  id: T;
  label: string;
  count?: number;
}

interface SavedViewSelectorProps<T extends string = string> {
  views: SavedViewOption<T>[];
  activeView: T;
  onSelect: (id: T) => void;
  ariaLabel?: string;
  className?: string;
}

export function SavedViewSelector<T extends string = string>({
  views,
  activeView,
  onSelect,
  ariaLabel = 'Saved operational views',
  className = '',
}: SavedViewSelectorProps<T>) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      tabIndex={0}
      className={`flex items-center gap-1 overflow-x-auto no-scrollbar ${className}`}
    >
      {views.map((view) => {
        const isActive = view.id === activeView;
        return (
          <button
            key={view.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onSelect(view.id)}
            className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors border ${
              isActive
                ? 'bg-[#CCE8E1]/75 dark:bg-[#004F46]/70 text-[#003830] dark:text-[#A3F2E4] border-[#00695C]/30 dark:border-[#80D5C4]/30'
                : 'bg-transparent text-[var(--md-sys-color-on-surface-variant)] border-transparent hover:bg-[var(--md-sys-color-surface-container)] hover:text-[var(--md-sys-color-on-surface)]'
            }`}
          >
            <span>{view.label}</span>
            {view.count !== undefined && (
              <span className="text-[11px] font-mono tabular-nums opacity-80">{view.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
