import React from 'react';
import { ShieldAlert, LogOut } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { authFetch } from '../../services/api';

export const ImpersonationBanner: React.FC = () => {
  const { securityContext, currentUser } = useAuth();

  if (!securityContext?.impersonating || !currentUser?.isPlatformStaff) {
    return null;
  }

  const handleEndImpersonation = async () => {
    try {
      const res = await authFetch('/api/platform/impersonate/end', {
        method: 'POST'
      });
      if (res.ok) {
        window.location.reload();
      }
    } catch (e) {
      console.error('Failed to end impersonation:', e);
    }
  };

  return (
    <div
      role="alert"
      aria-live="assertive"
      className="bg-[#B45309] text-white px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm font-medium shadow-sm z-50 relative"
    >
      <div className="flex items-center gap-2">
        <ShieldAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span>
          <strong>Active impersonation session:</strong> Acting as platform staff inside tenant{' '}
          <span className="font-mono bg-black/20 px-1.5 py-0.5 rounded">{securityContext.tenantId}</span>.
          All actions are recorded in the immutable audit log.
        </span>
      </div>
      <button
        type="button"
        onClick={handleEndImpersonation}
        className="min-h-[36px] flex items-center gap-1.5 bg-white text-[#78350F] hover:bg-amber-50 px-3 py-1 rounded-full text-xs font-semibold transition-colors shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-[#B45309]"
      >
        <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
        <span>End impersonation</span>
      </button>
    </div>
  );
};
