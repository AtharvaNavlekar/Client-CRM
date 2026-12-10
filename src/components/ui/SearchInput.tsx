import React, { useId } from 'react';
import { Search, X } from 'lucide-react';

export interface SearchInputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange'> {
  value: string;
  onChange: (value: string) => void;
  onClear?: () => void;
  shortcut?: string;
  containerClassName?: string;
}

export const SearchInput = React.forwardRef<HTMLInputElement, SearchInputProps>(
  (
    {
      value,
      onChange,
      onClear,
      shortcut,
      placeholder = 'Search...',
      className = '',
      containerClassName = '',
      id,
      'aria-label': ariaLabel,
      ...props
    },
    ref
  ) => {
    const generatedId = useId();
    const inputId = id || `search-input-${generatedId}`;

    const handleClear = () => {
      onChange('');
      onClear?.();
    };

    return (
      <div className={`relative flex items-center w-full group font-body ${containerClassName}`}>
        <Search
          className="w-4 h-4 text-[#475569] dark:text-[#94A3B8] absolute left-3.5 pointer-events-none group-focus-within:text-[#00695C] dark:group-focus-within:text-[#80D5C4] transition-colors"
          aria-hidden="true"
        />

        <input
          ref={ref}
          id={inputId}
          type="search"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          aria-label={ariaLabel || placeholder}
          className={`w-full h-10 pl-10 ${
            value || shortcut ? 'pr-10' : 'pr-3.5'
          } bg-[#F8FAF9] dark:bg-[#161A19] hover:bg-[#F1F5F4] dark:hover:bg-[#1A201E] focus:bg-[#FFFFFF] dark:focus:bg-[#161A19] border border-[#64748B]/40 dark:border-[#7E8FA6]/50 focus:border-[#00695C] dark:focus:border-[#80D5C4] rounded-full text-sm text-[#0F172A] dark:text-[#F1F5F9] placeholder-[#475569] dark:placeholder-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#00695C]/25 dark:focus:ring-[#80D5C4]/25 transition-colors duration-150 ${className}`}
          {...props}
        />

        {value ? (
          <button
            type="button"
            onClick={handleClear}
            className="absolute right-1.5 min-w-[34px] min-h-[34px] rounded-full flex items-center justify-center text-[#475569] hover:text-[#0F172A] hover:bg-[#E2E8F0]/70 dark:text-[#94A3B8] dark:hover:text-[#F1F5F9] dark:hover:bg-[#1F2423] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00695C] dark:focus-visible:ring-[#80D5C4]"
            aria-label="Clear search"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        ) : shortcut ? (
          <kbd
            aria-hidden="true"
            className="hidden sm:inline-flex items-center justify-center absolute right-3 px-1.5 py-0.5 text-[11px] font-mono font-semibold text-[#475569] dark:text-[#94A3B8] bg-[#FFFFFF] dark:bg-[#1F2423] border border-[#CBD5E1] dark:border-[#334155] rounded shadow-2xs pointer-events-none"
          >
            {shortcut}
          </kbd>
        ) : null}
      </div>
    );
  }
);

SearchInput.displayName = 'SearchInput';
