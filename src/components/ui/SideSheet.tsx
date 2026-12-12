import React, { useId } from 'react';
import { X } from 'lucide-react';
import { useModalFocusTrap } from '../../utils/useModalFocusTrap';

interface SideSheetProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  widthClass?: string;
}

export const SideSheet: React.FC<SideSheetProps> = ({
  isOpen,
  onClose,
  title,
  description,
  children,
  footer,
  widthClass = 'max-w-lg',
}) => {
  const titleId = useId();
  const descId = useId();
  const panelRef = useModalFocusTrap(isOpen, onClose);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/55 backdrop-blur-[1px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descId : undefined}
        className={`w-full ${widthClass} h-full bg-[var(--md-sys-color-background)] dark:bg-[#171D1B] border-l border-[var(--md-sys-color-outline-variant)] shadow-2xl flex flex-col`}
      >
        <div className="px-5 py-4 border-b border-[var(--md-sys-color-outline-variant)] flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2
              id={titleId}
              className="text-base font-bold text-[var(--md-sys-color-on-surface)] font-heading truncate"
            >
              {title}
            </h2>
            {description && (
              <p id={descId} className="text-xs text-[var(--md-sys-color-on-surface-variant)] mt-0.5">
                {description}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={`Close ${title}`}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-[var(--md-sys-color-on-surface-variant)] hover:bg-[var(--md-sys-color-surface-container)] shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4">{children}</div>

        {footer && (
          <div className="px-5 py-3.5 border-t border-[var(--md-sys-color-outline-variant)] bg-[var(--md-sys-color-surface-container-low)] flex items-center justify-end gap-2 shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};
