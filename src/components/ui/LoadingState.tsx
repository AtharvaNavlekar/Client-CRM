import React from 'react';
import { Loader2 } from 'lucide-react';

export interface LoadingStateProps {
  label?: string;
  size?: 'sm' | 'md' | 'lg';
  fullHeight?: boolean;
  className?: string;
}

export const LoadingState: React.FC<LoadingStateProps> = ({
  label = 'Loading data...',
  size = 'md',
  fullHeight = false,
  className = ''
}) => {
  const spinnerSizes = {
    sm: 'w-4 h-4',
    md: 'w-7 h-7',
    lg: 'w-10 h-10'
  }[size];

  return (
    <div
      role="status"
      aria-live="polite"
      className={`flex flex-col items-center justify-center font-body ${
        fullHeight ? 'min-h-[300px] h-full' : 'py-8'
      } ${className}`}
    >
      <Loader2
        aria-hidden="true"
        className={`${spinnerSizes} text-[#00695C] dark:text-[#80D5C4] animate-spin motion-reduce:animate-none mb-3`}
      />
      {label && (
        <p className="text-xs font-medium text-[#475569] dark:text-[#94A3B8] tracking-wide">
          {label}
        </p>
      )}
    </div>
  );
};
