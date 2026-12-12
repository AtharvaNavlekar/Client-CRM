import React, { useState, useRef, useEffect, useCallback, useId } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';

interface SidebarTooltipProps {
  label: string;
  secondary?: string;
  enabled: boolean;
  children: (triggerProps: {
    onMouseEnter: (e: React.MouseEvent<HTMLElement>) => void;
    onMouseLeave: () => void;
    onFocus: (e: React.FocusEvent<HTMLElement>) => void;
    onBlur: () => void;
    'aria-describedby'?: string;
  }) => React.ReactNode;
}

interface TooltipCoords {
  top: number;
  left: number;
}

/**
 * Portal-based accessible tooltip for collapsed sidebar navigation items, profile avatar, and toggle control.
 * Renders directly in document.body so it is never clipped by the sidebar's overflow:hidden container.
 */
export const SidebarTooltip: React.FC<SidebarTooltipProps> = ({
  label,
  secondary,
  enabled,
  children,
}) => {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<TooltipCoords | null>(null);
  const anchorRef = useRef<HTMLElement | null>(null);
  const tooltipId = useId();
  const prefersReducedMotion = useReducedMotion();

  const updatePosition = useCallback((el: HTMLElement | null) => {
    if (!el || typeof window === 'undefined') return;
    const rect = el.getBoundingClientRect();
    const estimatedHeight = secondary ? 40 : 28;
    const rawTop = rect.top + rect.height / 2;
    const clampedTop = Math.max(
      estimatedHeight / 2 + 8,
      Math.min(window.innerHeight - estimatedHeight / 2 - 8, rawTop)
    );
    const sidebarEl = el.closest('#app-sidebar');
    const rightEdge = sidebarEl ? sidebarEl.getBoundingClientRect().right : rect.right;
    const left = Math.min(window.innerWidth - 160, rightEdge + 10);
    setCoords({ top: clampedTop, left });
  }, [secondary]);

  const hide = useCallback(() => {
    setOpen(false);
  }, []);

  const show = useCallback(
    (el: HTMLElement) => {
      if (!enabled) return;
      anchorRef.current = el;
      updatePosition(el);
      setOpen(true);
    },
    [enabled, updatePosition]
  );

  // Immediately dismiss if sidebar expands or Escape is pressed or user scrolls
  useEffect(() => {
    if (!enabled) {
      setOpen(false);
      return;
    }
    if (!open) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const handleScrollOrResize = () => {
      if (anchorRef.current) {
        updatePosition(anchorRef.current);
      } else {
        setOpen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [enabled, open, updatePosition]);

  return (
    <>
      {children({
        onMouseEnter: (e) => show(e.currentTarget),
        onMouseLeave: hide,
        onFocus: (e) => show(e.currentTarget),
        onBlur: hide,
        'aria-describedby': enabled && open ? tooltipId : undefined,
      })}
      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {enabled && open && coords && (
              <motion.div
                id={tooltipId}
                role="tooltip"
                initial={prefersReducedMotion ? { opacity: 1, y: '-50%' } : { opacity: 0, x: -4, y: '-50%' }}
                animate={{ opacity: 1, x: 0, y: '-50%' }}
                exit={prefersReducedMotion ? { opacity: 0, y: '-50%' } : { opacity: 0, x: -4, y: '-50%' }}
                transition={{ duration: prefersReducedMotion ? 0 : 0.12, ease: 'easeOut' }}
                style={{
                  position: 'fixed',
                  top: `${coords.top}px`,
                  left: `${coords.left}px`,
                }}
                className="pointer-events-none z-[120] px-2.5 py-1.5 rounded-lg bg-[#18211F] dark:bg-[#F4F4F5] text-white dark:text-[#0A0A0A] text-xs font-medium whitespace-nowrap shadow-md border border-white/10 dark:border-black/10"
              >
                <div className="leading-tight font-semibold">{label}</div>
                {secondary && (
                  <div className="text-[10px] opacity-80 leading-tight mt-0.5">{secondary}</div>
                )}
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )}
    </>
  );
};
