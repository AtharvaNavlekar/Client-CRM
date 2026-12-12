import React from 'react';

export interface TabItem<T extends string = string> {
  id: T;
  label: string;
  domId?: string;
  icon?: React.ReactNode;
  badge?: string | number;
  disabled?: boolean;
  group?: string;
}

interface TabsProps<T extends string = string> {
  items: TabItem<T>[];
  activeId: T;
  onChange: (id: T) => void;
  ariaLabel: string;
  orientation?: 'horizontal' | 'vertical';
  className?: string;
}

export function Tabs<T extends string = string>({
  items,
  activeId,
  onChange,
  ariaLabel,
  orientation = 'horizontal',
  className = '',
}: TabsProps<T>) {
  if (orientation === 'vertical') {
    const groups = Array.from(new Set(items.map((item) => item.group || 'General')));
    return (
      <nav aria-label={ariaLabel} className={`space-y-4 ${className}`}>
        {groups.map((group) => {
          const groupItems = items.filter((item) => (item.group || 'General') === group);
          return (
            <div key={group} className="space-y-1">
              {groups.length > 1 && (
                <p className="px-3 text-[11px] font-semibold uppercase tracking-wider text-[var(--md-sys-color-on-surface-variant)]">
                  {group}
                </p>
              )}
              <div role="tablist" aria-orientation="vertical" className="space-y-0.5">
                {groupItems.map((item) => {
                  const active = item.id === activeId;
                  return (
                    <button
                      key={item.id}
                      id={item.domId}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      disabled={item.disabled}
                      onClick={() => onChange(item.id)}
                      className={`w-full min-h-[40px] px-3 py-2 rounded-lg text-left text-xs font-semibold flex items-center justify-between gap-2 transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-[#CCE8E1]/70 dark:bg-[#004F46]/60 text-[#004D40] dark:text-[#A3F2E4]'
                          : 'text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container)] hover:text-[var(--md-sys-color-on-surface)]'
                      } disabled:opacity-50`}
                    >
                      <span className="flex items-center gap-2 min-w-0 truncate">
                        {item.icon}
                        <span className="truncate">{item.label}</span>
                      </span>
                      {item.badge !== undefined && (
                        <span className="text-[11px] font-mono tabular-nums text-[var(--md-sys-color-on-surface-variant)]">
                          {item.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>
    );
  }

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      tabIndex={0}
      className={`flex items-center gap-1 overflow-x-auto no-scrollbar border-b border-[var(--md-sys-color-outline-variant)] ${className}`}
    >
      {items.map((item) => {
        const active = item.id === activeId;
        return (
          <button
            key={item.id}
            id={item.domId}
            type="button"
            role="tab"
            aria-selected={active}
            disabled={item.disabled}
            onClick={() => onChange(item.id)}
            className={`min-h-[40px] px-3.5 py-2 text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap border-b-2 transition-colors shrink-0 ${
              active
                ? 'border-[var(--md-sys-color-primary)] text-[var(--md-sys-color-primary)]'
                : 'border-transparent text-[var(--md-sys-color-on-surface-variant)] hover:text-[var(--md-sys-color-on-surface)]'
            } disabled:opacity-50`}
          >
            {item.icon}
            <span>{item.label}</span>
            {item.badge !== undefined && (
              <span className="text-[11px] font-mono tabular-nums opacity-80">{item.badge}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
