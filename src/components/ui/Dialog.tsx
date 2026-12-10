import React, { useId } from 'react';
import { X } from 'lucide-react';
import { useModalFocusTrap } from '../../utils/useModalFocusTrap';

export interface DialogProps {
  isOpen: boolean;
  onClose: () => void;
  title?: string;
  description?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  maxWidth?: 'sm' | 'md' | 'lg' | 'xl' | '2xl';
  closeOnBackdrop?: boolean;
  initialFocusSelector?: string;
  className?: string;
}

export const Dialog: React.FC<DialogProps> = ({
  isOpen,
  onClose,
  title,
  description,
  children,
  footer,
  maxWidth = 'md',
  closeOnBackdrop = true,
  initialFocusSelector,
  className = ''
}) => {
  const modalRef = useModalFocusTrap(isOpen, onClose, initialFocusSelector);
  const titleId = useId();
  const descriptionId = useId();

  if (!isOpen) return null;

  const widthClasses: Record<NonNullable<DialogProps['maxWidth']>, string> = {
    sm: 'max-w-sm',
    md: 'max-w-md',
    lg: 'max-w-lg',
    xl: 'max-w-xl',
    '2xl': 'max-w-2xl'
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0F172A]/60 backdrop-blur-xs motion-safe:animate-in motion-safe:fade-in duration-150"
      onMouseDown={(e) => {
        if (closeOnBackdrop && e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
        className={`relative w-full ${widthClasses[maxWidth]} bg-[#FFFFFF] dark:bg-[#161A19] border border-[#E2E8F0] dark:border-[#334155] rounded-[28px] shadow-2xl flex flex-col max-h-[90dvh] overflow-hidden font-body outline-none ${className}`}
      >
        {(title || description) && (
          <div className="flex items-start justify-between gap-4 px-6 py-4 border-b border-[#E2E8F0] dark:border-[#242C29] shrink-0">
            <div className="space-y-1 min-w-0">
              {title && (
                <h2
                  id={titleId}
                  className="text-lg font-semibold font-heading text-[#0F172A] dark:text-[#F1F5F9] tracking-tight"
                >
                  {title}
                </h2>
              )}
              {description && (
                <p
                  id={descriptionId}
                  className="text-xs sm:text-sm text-[#475569] dark:text-[#94A3B8]"
                >
                  {description}
                </p>
              )}
            </div>

            <button
              type="button"
              onClick={onClose}
              className="min-w-[44px] min-h-[44px] -mr-2 -mt-1.5 rounded-full text-[#475569] hover:text-[#0F172A] hover:bg-[#F1F5F4] dark:text-[#94A3B8] dark:hover:text-[#F1F5F9] dark:hover:bg-[#1F2423] flex items-center justify-center transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00695C] dark:focus-visible:ring-[#80D5C4]"
              aria-label="Close dialog"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        )}

        <div className="p-6 overflow-y-auto flex-1 text-sm text-[#0F172A] dark:text-[#F1F5F9]">
          {children}
        </div>

        {footer && (
          <div className="px-6 py-4 bg-[#F8FAF9] dark:bg-[#111514] border-t border-[#E2E8F0] dark:border-[#242C29] flex flex-wrap items-center justify-end gap-2.5 shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};
