import React from 'react';
import { Activity } from 'lucide-react';

export const AuthBrand: React.FC<{ className?: string }> = ({ className = '' }) => {
  return (
    <div className={`flex items-center space-x-2.5 ${className}`}>
      <div className="w-9 h-9 rounded-xl bg-[#00695C] dark:bg-[#004F46] flex items-center justify-center text-white shadow-sm ring-2 ring-[#00695C]/20 dark:ring-[#80D5C4]/25">
        <Activity className="w-5 h-5 text-white stroke-[2.5]" aria-hidden="true" />
      </div>
      <div className="flex flex-col">
        <span className="text-xl font-bold tracking-tight text-[#18211F] dark:text-[#F1F5F3] leading-none font-heading">
          Dial<span className="text-[#00695C] dark:text-[#80D5C4]">Pulse</span>
        </span>
        <span className="text-[10px] font-semibold text-[#52605C] dark:text-[#AFBBB7] tracking-wider uppercase mt-0.5">
          Enterprise CRM
        </span>
      </div>
    </div>
  );
};
