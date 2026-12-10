import React, { useId, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { useModalFocusTrap } from '../../utils/useModalFocusTrap';

interface BottomSheetProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  maxHeightClass?: string;
}

export const BottomSheet: React.FC<BottomSheetProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  children,
  footer,
  maxHeightClass = 'max-h-[85dvh]'
}) => {
  const sheetRef = useModalFocusTrap(isOpen, onClose);
  const titleId = useId();
  const subtitleId = useId();
  const [dragY, setDragY] = useState(0);
  const startYRef = useRef<number | null>(null);

  if (!isOpen) return null;

  const handleTouchStart = (e: React.TouchEvent) => {
    startYRef.current = e.touches[0].clientY;
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (startYRef.current === null) return;
    const deltaY = e.touches[0].clientY - startYRef.current;
    if (deltaY > 0) {
      setDragY(deltaY);
    }
  };

  const handleTouchEnd = () => {
    if (dragY > 100) {
      onClose();
    }
    setDragY(0);
    startYRef.current = null;
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#0F172A]/60 backdrop-blur-xs motion-safe:animate-in motion-safe:fade-in duration-150"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={subtitle ? subtitleId : undefined}
        tabIndex={-1}
        style={{
          transform: dragY > 0 ? `translateY(${dragY}px)` : undefined,
          transition: dragY > 0 ? 'none' : 'transform 220ms cubic-bezier(0.2, 0, 0, 1)'
        }}
        className={`w-full sm:max-w-lg ${maxHeightClass} bg-[#FFFFFF] dark:bg-[#161A19] rounded-t-[28px] shadow-2xl border-t border-x border-[#E2E8F0] dark:border-[#334155] flex flex-col overflow-hidden pb-safe outline-none`}
      >
        {/* Drag Handle Area */}
        <div
          className="pt-3 pb-1 flex flex-col items-center cursor-grab active:cursor-grabbing shrink-0 select-none touch-none"
          onTouchStart={handleTouchStart}
          onTouchMove={handleTouchMove}
          onTouchEnd={handleTouchEnd}
        >
          <div className="w-10 h-1 rounded-full bg-[#64748B]/40 dark:bg-[#94A3B8]/40" aria-hidden="true" />
        </div>

        {/* Header */}
        <div className="px-5 py-2.5 flex items-center justify-between border-b border-[#E2E8F0] dark:border-[#242C29] shrink-0">
          <div className="min-w-0 pr-3">
            <h3
              id={titleId}
              className="text-base font-semibold text-[#0F172A] dark:text-[#F1F5F9] truncate font-heading"
            >
              {title}
            </h3>
            {subtitle && (
              <p id={subtitleId} className="text-xs text-[#475569] dark:text-[#94A3B8] truncate">
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={`Close ${title}`}
            className="min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center text-[#475569] dark:text-[#94A3B8] hover:bg-[#F1F5F4] dark:hover:bg-[#1F2423] transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00695C] dark:focus-visible:ring-[#80D5C4]"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {children}
        </div>

        {/* Optional Fixed Footer */}
        {footer && (
          <div className="px-5 py-3.5 border-t border-[#E2E8F0] dark:border-[#242C29] bg-[#F8FAF9] dark:bg-[#111514] shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};
