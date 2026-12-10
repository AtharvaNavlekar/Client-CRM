import { useEffect, useRef } from 'react';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'textarea:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
  '[contenteditable="true"]'
].join(', ');

// Track stacked open modals so Escape only dismisses the topmost dialog
// and body scroll locking stays reference-counted across nested overlays.
const activeModalStack: symbol[] = [];
let scrollLockCount = 0;
let previousBodyOverflow: string | null = null;

function acquireBodyScrollLock(): void {
  if (typeof document === 'undefined') return;
  if (scrollLockCount === 0) {
    previousBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
  }
  scrollLockCount += 1;
}

function releaseBodyScrollLock(): void {
  if (typeof document === 'undefined') return;
  scrollLockCount = Math.max(0, scrollLockCount - 1);
  if (scrollLockCount === 0) {
    document.body.style.overflow = previousBodyOverflow ?? '';
    previousBodyOverflow = null;
  }
}

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) =>
      !el.hasAttribute('disabled') &&
      el.getAttribute('aria-hidden') !== 'true' &&
      el.offsetParent !== null
  );
}

/**
 * WCAG 2.2 AA Focus Trap Hook for modals, drawers, and bottom sheets:
 * 1. Captures previously focused element before modal opens and restores it on close.
 * 2. Coordinates nested modals via a shared stack so Escape only closes the topmost overlay.
 * 3. Traps Tab / Shift+Tab focus cleanly inside the container (including when focus leaves).
 * 4. Reference-counts body scroll lock so closing a nested modal does not unlock parent scroll.
 */
export function useModalFocusTrap(
  isOpen: boolean,
  onClose?: () => void,
  initialFocusSelector?: string
) {
  const containerRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  const modalTokenRef = useRef<symbol>(Symbol('dialpulse-modal'));

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!isOpen) return;

    const modalToken = modalTokenRef.current;
    activeModalStack.push(modalToken);
    acquireBodyScrollLock();

    previousFocusRef.current = document.activeElement as HTMLElement | null;

    const timer = window.setTimeout(() => {
      const container = containerRef.current;
      if (!container) return;

      if (initialFocusSelector) {
        const target = container.querySelector<HTMLElement>(initialFocusSelector);
        if (target && !target.hasAttribute('disabled')) {
          target.focus();
          return;
        }
      }

      const focusables = getFocusableElements(container);
      if (focusables.length > 0) {
        focusables[0].focus();
      } else {
        if (!container.hasAttribute('tabindex')) {
          container.setAttribute('tabindex', '-1');
        }
        container.focus();
      }
    }, 30);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (activeModalStack[activeModalStack.length - 1] !== modalToken) {
        return;
      }

      if (e.key === 'Escape') {
        if (onCloseRef.current) {
          e.preventDefault();
          e.stopPropagation();
          onCloseRef.current();
        }
        return;
      }

      if (e.key !== 'Tab') return;

      const container = containerRef.current;
      if (!container) return;

      const focusables = getFocusableElements(container);
      if (focusables.length === 0) {
        e.preventDefault();
        container.focus();
        return;
      }

      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement as HTMLElement | null;

      if (!active || !container.contains(active)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
        return;
      }

      if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown, true);

    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('keydown', handleKeyDown, true);

      const idx = activeModalStack.lastIndexOf(modalToken);
      if (idx !== -1) {
        activeModalStack.splice(idx, 1);
      }

      releaseBodyScrollLock();

      if (previousFocusRef.current && document.body.contains(previousFocusRef.current)) {
        const toRestore = previousFocusRef.current;
        window.requestAnimationFrame(() => {
          if (document.body.contains(toRestore)) {
            toRestore.focus();
          }
        });
      }
    };
  }, [isOpen, initialFocusSelector]);

  return containerRef;
}
