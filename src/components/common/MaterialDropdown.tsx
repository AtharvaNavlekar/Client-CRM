import React, { useState, useRef, useEffect, useCallback, useId } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Check } from 'lucide-react';

export interface DropdownOption {
  value: string;
  label: string;
  icon?: React.ReactNode;
  badgeColor?: string;
}

export interface MaterialDropdownProps {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  options: DropdownOption[];
  placeholder?: string;
  ariaLabel?: string;
  disabled?: boolean;
  /** Visual style preset */
  variant?: 'pill' | 'form' | 'chip' | 'bare';
  /** Extra classes on the trigger button */
  triggerClassName?: string;
  /** Extra classes on the outer wrapper */
  className?: string;
  /** Icon shown on the left side of the trigger */
  leadingIcon?: React.ReactNode;
}

export const MaterialDropdown: React.FC<MaterialDropdownProps> = ({
  id,
  value,
  onChange,
  options,
  placeholder = 'Select...',
  ariaLabel,
  disabled = false,
  variant = 'pill',
  triggerClassName = '',
  className = '',
  leadingIcon,
}) => {
  const generatedId = useId();
  const baseId = id || `md-${generatedId}`;
  const listboxId = `${baseId}-listbox`;

  const [isOpen, setIsOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const [menuPos, setMenuPos] = useState<{
    top: number;
    left: number;
    minWidth: number;
    maxHeight: number;
    openUpward: boolean;
  }>({ top: 0, left: 0, minWidth: 160, maxHeight: 280, openUpward: false });

  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLUListElement>(null);

  const selectedOption = options.find((o) => o.value === value);

  const updateMenuPosition = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const viewportH = window.innerHeight;
    const viewportW = window.innerWidth;
    const estimatedMenuH = Math.min(options.length * 42 + 12, 288);
    const spaceBelow = viewportH - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const openUpward = spaceBelow < estimatedMenuH && spaceAbove > spaceBelow;

    const minWidth = Math.max(rect.width, 168);
    let left = rect.left;
    if (left + minWidth > viewportW - 12) {
      left = Math.max(12, viewportW - minWidth - 12);
    }

    const maxHeight = Math.min(288, Math.max(140, openUpward ? spaceAbove : spaceBelow));
    const top = openUpward ? rect.top - Math.min(estimatedMenuH, maxHeight) - 4 : rect.bottom + 4;

    setMenuPos({ top, left, minWidth, maxHeight, openUpward });
  }, [options.length]);

  const openMenu = useCallback(() => {
    if (disabled) return;
    updateMenuPosition();
    const curIdx = options.findIndex((o) => o.value === value);
    setHighlightedIndex(curIdx >= 0 ? curIdx : 0);
    setIsOpen(true);
  }, [disabled, options, updateMenuPosition, value]);

  const closeMenu = useCallback(() => {
    setIsOpen(false);
    setHighlightedIndex(-1);
  }, []);

  const selectOption = useCallback(
    (optValue: string) => {
      onChange(optValue);
      closeMenu();
      triggerRef.current?.focus();
    },
    [onChange, closeMenu]
  );

  // Close on outside click / scroll / resize
  useEffect(() => {
    if (!isOpen) return;

    const handleOutsideClick = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current &&
        !triggerRef.current.contains(target) &&
        menuRef.current &&
        !menuRef.current.contains(target)
      ) {
        closeMenu();
      }
    };

    const handleScrollOrResize = (e: Event) => {
      if (menuRef.current && menuRef.current.contains(e.target as Node)) return;
      updateMenuPosition();
    };

    document.addEventListener('mousedown', handleOutsideClick);
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [isOpen, closeMenu, updateMenuPosition]);

  // Scroll highlighted option into view
  useEffect(() => {
    if (!isOpen || highlightedIndex < 0 || !menuRef.current) return;
    const item = menuRef.current.children[highlightedIndex] as HTMLElement | undefined;
    item?.scrollIntoView({ block: 'nearest' });
  }, [isOpen, highlightedIndex]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;

    if (!isOpen) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openMenu();
      }
      return;
    }

    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        setHighlightedIndex((prev) => (prev + 1) % Math.max(1, options.length));
        break;
      case 'ArrowUp':
        e.preventDefault();
        setHighlightedIndex((prev) => (prev - 1 + options.length) % Math.max(1, options.length));
        break;
      case 'Home':
        e.preventDefault();
        setHighlightedIndex(0);
        break;
      case 'End':
        e.preventDefault();
        setHighlightedIndex(Math.max(0, options.length - 1));
        break;
      case 'Enter':
      case ' ':
        e.preventDefault();
        if (highlightedIndex >= 0 && options[highlightedIndex]) {
          selectOption(options[highlightedIndex].value);
        }
        break;
      case 'Escape':
        e.preventDefault();
        e.stopPropagation();
        closeMenu();
        triggerRef.current?.focus();
        break;
      case 'Tab':
        closeMenu();
        break;
    }
  };

  // Trigger styling per variant (WCAG AA borders & text contrast)
  const variantClasses: Record<string, string> = {
    pill: `inline-flex items-center justify-between gap-2 px-3.5 py-2 text-xs font-medium rounded-full
      bg-[#FFFFFF] dark:bg-[#161A19] text-[#0F172A] dark:text-[#F1F5F9]
      border border-[#64748B]/45 dark:border-[#7E8FA6]/55
      hover:border-[#00695C] dark:hover:border-[#80D5C4] hover:bg-[#F8FAF9] dark:hover:bg-[#1A201E]
      min-h-[38px]`,
    form: `w-full flex items-center justify-between gap-2 px-3.5 py-2 text-xs font-medium rounded-xl
      bg-[#FFFFFF] dark:bg-[#161A19] text-[#0F172A] dark:text-[#F1F5F9]
      border border-[#64748B]/45 dark:border-[#7E8FA6]/55
      hover:border-[#00695C] dark:hover:border-[#80D5C4]
      min-h-[40px]`,
    chip: `inline-flex items-center justify-between gap-1.5 px-2.5 py-1 text-xs font-medium rounded-lg
      bg-[#F1F5F4] dark:bg-[#1E293B] text-[#0F172A] dark:text-[#F1F5F9]
      border border-[#64748B]/35 dark:border-[#7E8FA6]/45
      hover:border-[#00695C] dark:hover:border-[#80D5C4]
      min-h-[32px]`,
    bare: `inline-flex items-center justify-between gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-full
      bg-transparent text-[#0F172A] dark:text-[#F1F5F9]
      hover:bg-[#F1F5F4] dark:hover:bg-[#1E293B]
      min-h-[34px]`,
  };

  const activeDescendantId =
    isOpen && highlightedIndex >= 0 ? `${baseId}-opt-${highlightedIndex}` : undefined;

  return (
    <div className={`relative ${variant === 'form' ? 'w-full' : 'inline-block'} ${className}`}>
      <button
        ref={triggerRef}
        id={baseId}
        type="button"
        role="combobox"
        aria-expanded={isOpen}
        aria-haspopup="listbox"
        aria-controls={listboxId}
        aria-activedescendant={activeDescendantId}
        aria-label={ariaLabel || placeholder}
        disabled={disabled}
        onClick={(e) => {
          e.stopPropagation();
          if (isOpen) closeMenu();
          else openMenu();
        }}
        onKeyDown={handleKeyDown}
        className={`transition-colors duration-150 select-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00695C] dark:focus-visible:ring-[#80D5C4] focus-visible:ring-offset-1 ${
          isOpen
            ? 'border-[#00695C] dark:border-[#80D5C4] ring-2 ring-[#00695C]/25 dark:ring-[#80D5C4]/25'
            : ''
        } ${disabled ? 'opacity-50 cursor-not-allowed' : ''} ${variantClasses[variant]} ${triggerClassName}`}
      >
        <span className="flex items-center gap-2 truncate">
          {leadingIcon && <span className="shrink-0 opacity-80" aria-hidden="true">{leadingIcon}</span>}
          <span className={`truncate ${!selectedOption ? 'text-[#475569] dark:text-[#94A3B8]' : ''}`}>
            {selectedOption ? selectedOption.label : placeholder}
          </span>
        </span>
        <ChevronDown
          aria-hidden="true"
          className={`w-3.5 h-3.5 shrink-0 text-[#475569] dark:text-[#94A3B8] transition-transform duration-150 ${
            isOpen ? 'rotate-180 text-[#00695C] dark:text-[#80D5C4]' : ''
          }`}
        />
      </button>

      {isOpen &&
        createPortal(
          <ul
            ref={menuRef}
            id={listboxId}
            role="listbox"
            aria-label={ariaLabel || placeholder}
            style={{
              position: 'fixed',
              top: `${menuPos.top}px`,
              left: `${menuPos.left}px`,
              minWidth: `${menuPos.minWidth}px`,
              maxHeight: `${menuPos.maxHeight}px`,
              zIndex: 9999,
            }}
            className="m3-dropdown-menu overflow-y-auto py-1.5 rounded-2xl bg-[#FFFFFF] dark:bg-[#161A19] border border-[#CBD5E1] dark:border-[#334155] shadow-[0_8px_28px_rgba(0,0,0,0.14)] dark:shadow-[0_8px_28px_rgba(0,0,0,0.5)] focus:outline-none"
          >
            {options.map((opt, idx) => {
              const isSelected = opt.value === value;
              const isHighlighted = idx === highlightedIndex;
              return (
                <li
                  key={opt.value}
                  id={`${baseId}-opt-${idx}`}
                  role="option"
                  aria-selected={isSelected}
                  onMouseEnter={() => setHighlightedIndex(idx)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    selectOption(opt.value);
                  }}
                  className={`flex items-center justify-between gap-2.5 px-3.5 py-2.5 text-xs cursor-pointer transition-colors duration-100 select-none ${
                    isSelected
                      ? 'bg-[#CCE8E1] dark:bg-[#004F46] text-[#00201B] dark:text-[#A3F2E4] font-semibold'
                      : isHighlighted
                      ? 'bg-[#F1F5F4] dark:bg-[#1E293B] text-[#0F172A] dark:text-[#F1F5F9]'
                      : 'text-[#0F172A] dark:text-[#F1F5F9]'
                  }`}
                >
                  <span className="flex items-center gap-2 truncate">
                    {opt.icon && <span className="shrink-0" aria-hidden="true">{opt.icon}</span>}
                    {opt.badgeColor && (
                      <span className={`w-2 h-2 rounded-full shrink-0 ${opt.badgeColor}`} aria-hidden="true" />
                    )}
                    <span className="truncate">{opt.label}</span>
                  </span>
                  {isSelected && (
                    <Check
                      aria-hidden="true"
                      className="w-3.5 h-3.5 shrink-0 text-[#00695C] dark:text-[#80D5C4]"
                    />
                  )}
                </li>
              );
            })}
          </ul>,
          document.body
        )}
    </div>
  );
};
