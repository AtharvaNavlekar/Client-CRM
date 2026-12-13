import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { ShieldCheck, Keyboard, LogOut, X, HelpCircle } from 'lucide-react';
import { useAuth, usePolicy } from '../../context/AuthContext';
import { useTheme, type UiDensity } from '../../context/ThemeContext';
import { AccountSecurity } from '../auth/AccountSecurity';
import { useModalFocusTrap } from '../../utils/useModalFocusTrap';
import { useSlashShortcutPreference } from '../../utils/useSlashShortcutPreference';

export function getRoleBadgeLabel(role?: string): string {
  switch (role) {
    case 'owner':
      return 'Owner';
    case 'cto':
      return 'CTO';
    case 'it':
      return 'IT Admin';
    case 'tl_head':
      return 'Manager';
    case 'tl':
      return 'Team Leader';
    case 'platform_admin':
      return 'Platform Admin';
    case 'platform_support':
      return 'Platform Support';
    case 'platform_security':
      return 'Platform Security';
    default:
      return 'Telecaller';
  }
}

export function getWorkspaceLabel(isPlatformStaff?: boolean, tenantId?: string): string {
  if (isPlatformStaff) return 'Platform';
  if (tenantId === 'tenant-zenith') return 'Zenith EdTech';
  return 'Apex Realty';
}

interface AccountMenuPanelProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenSecurityModal: () => void;
  onOpenSupport?: () => void;
  /** When provided, renders via portal fixed near the anchor button (used by Sidebar to avoid overflow clipping). */
  anchorRect?: DOMRect | null;
  /** Reference to the trigger element so clicking it does not double-toggle via outside-click listener. */
  triggerRef?: React.RefObject<HTMLElement | null>;
}

export const AccountMenuPanel: React.FC<AccountMenuPanelProps> = ({
  isOpen,
  onClose,
  onOpenSecurityModal,
  onOpenSupport,
  anchorRect,
  triggerRef,
}) => {
  const { currentUser, logout, securityContext } = useAuth();
  const { hasModule } = usePolicy();
  const { density, setDensity } = useTheme();
  const { slashShortcutEnabled, toggleSlashShortcut } = useSlashShortcutPreference();
  const menuRef = useRef<HTMLDivElement>(null);

  const roleBadgeLabel = getRoleBadgeLabel(currentUser?.role);
  const workspaceLabel = getWorkspaceLabel(
    Boolean(currentUser?.isPlatformStaff || securityContext?.isPlatformStaff),
    securityContext?.tenantId
  );
  const canOpenSupport = Boolean(onOpenSupport && hasModule('support'));

  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (menuRef.current?.contains(target)) return;
      if (triggerRef?.current?.contains(target)) return;
      onClose();
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
        triggerRef?.current?.focus();
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose, triggerRef]);

  if (!isOpen) return null;

  const menuContent = (
    <div
      ref={menuRef}
      role="menu"
      aria-label="Account options"
      className={
        anchorRect
          ? 'w-72 rounded-xl bg-white dark:bg-[#161A19] border border-[#D8E0DD] dark:border-[#34403C] shadow-xl py-2 z-[110]'
          : 'absolute right-0 mt-2 w-72 rounded-xl bg-white dark:bg-[#161A19] border border-[#D8E0DD] dark:border-[#34403C] shadow-xl py-2 z-50'
      }
      style={
        anchorRect && typeof window !== 'undefined'
          ? {
              position: 'fixed',
              left: `${Math.min(
                window.innerWidth - 296,
                Math.max(12, anchorRect.width <= 72 ? anchorRect.right + 10 : anchorRect.left)
              )}px`,
              bottom: `${Math.max(12, window.innerHeight - anchorRect.top + 8)}px`,
            }
          : undefined
      }
    >
      <div className="px-3.5 py-2.5 border-b border-[#E2E8F0] dark:border-[#2A3331]">
        <p className="text-xs font-bold text-[#0F172A] dark:text-[#F1F5F9] truncate">
          {currentUser?.name}
        </p>
        <p className="text-[11px] text-[#475569] dark:text-[#94A3B8] truncate">
          {currentUser?.email}
        </p>
        <p className="text-[11px] text-[#00695C] dark:text-[#80D5C4] font-medium mt-1">
          {roleBadgeLabel} · {workspaceLabel}
        </p>
      </div>

      <div className="py-1">
        <button
          id="btn-open-account-security"
          type="button"
          role="menuitem"
          onClick={() => {
            onClose();
            onOpenSecurityModal();
          }}
          className="w-full px-3.5 py-2.5 text-left text-xs font-medium text-[#0F172A] dark:text-[#F1F5F9] hover:bg-[#F8FAF9] dark:hover:bg-[#1B2120] flex items-center gap-2.5 transition-colors"
        >
          <ShieldCheck className="w-4 h-4 text-[#00695C] dark:text-[#80D5C4] shrink-0" aria-hidden="true" />
          <div>
            <div className="font-semibold">Account security (MFA)</div>
            <div className="text-[11px] text-[#475569] dark:text-[#94A3B8]">
              Authenticator app &amp; recovery codes
            </div>
          </div>
        </button>

        {canOpenSupport && (
          <button
            id="btn-open-account-support"
            type="button"
            role="menuitem"
            onClick={() => {
              onClose();
              onOpenSupport?.();
            }}
            className="w-full px-3.5 py-2.5 text-left text-xs font-medium text-[#0F172A] dark:text-[#F1F5F9] hover:bg-[#F8FAF9] dark:hover:bg-[#1B2120] flex items-center gap-2.5 transition-colors"
          >
            <HelpCircle className="w-4 h-4 text-[#475569] dark:text-[#94A3B8] shrink-0" aria-hidden="true" />
            <div>
              <div className="font-semibold">Help &amp; Support</div>
              <div className="text-[11px] text-[#475569] dark:text-[#94A3B8]">
                Report an issue or view your support tickets
              </div>
            </div>
          </button>
        )}

        <button
          id="btn-toggle-slash-shortcut"
          type="button"
          role="menuitemcheckbox"
          aria-checked={slashShortcutEnabled}
          onClick={toggleSlashShortcut}
          className="w-full px-3.5 py-2.5 text-left text-xs font-medium text-[#0F172A] dark:text-[#F1F5F9] hover:bg-[#F8FAF9] dark:hover:bg-[#1B2120] flex items-center justify-between gap-2 transition-colors"
        >
          <span className="flex items-center gap-2.5">
            <Keyboard className="w-4 h-4 text-[#475569] dark:text-[#94A3B8] shrink-0" aria-hidden="true" />
            <span>
              <span className="block font-semibold">&quot;/&quot; Lead search shortcut</span>
              <span className="block text-[11px] text-[#475569] dark:text-[#94A3B8]">
                {slashShortcutEnabled ? 'Enabled (press / to search leads)' : 'Disabled for accessibility'}
              </span>
            </span>
          </span>
          <span
            className={`shrink-0 px-2 py-0.5 rounded text-[10px] font-bold ${
              slashShortcutEnabled
                ? 'bg-[#CCE8E1] dark:bg-[#004F46] text-[#00201B] dark:text-[#A3F2E4]'
                : 'bg-slate-100 dark:bg-slate-800 text-[#475569] dark:text-[#94A3B8]'
            }`}
          >
            {slashShortcutEnabled ? 'On' : 'Off'}
          </span>
        </button>

        {/* Interface Density Quick Switcher (DPC-UXR-018) */}
        <div
          role="group"
          aria-label="Interface density"
          className="px-3.5 py-2 border-t border-[#E2E8F0] dark:border-[#2A3331]"
        >
          <div className="text-[11px] font-semibold text-[#475569] dark:text-[#94A3B8] mb-1.5">
            Interface density
          </div>
          <div className="grid grid-cols-3 gap-1">
            {(
              [
                { id: 'compact' as UiDensity, label: 'Compact' },
                { id: 'comfortable' as UiDensity, label: 'Comfy' },
                { id: 'spacious' as UiDensity, label: 'Spacious' },
              ]
            ).map((opt) => {
              const active = density === opt.id;
              return (
                <button
                  key={opt.id}
                  id={`menu-density-${opt.id}`}
                  type="button"
                  role="menuitemradio"
                  aria-checked={active}
                  onClick={() => setDensity(opt.id)}
                  className={`py-1.5 px-1.5 rounded-md text-[11px] font-semibold transition-colors ${
                    active
                      ? 'bg-[#00695C] text-white'
                      : 'bg-[#F1F5F4] dark:bg-[#1B2120] text-[#334155] dark:text-[#CBD5E1] hover:bg-[#E2E8F0] dark:hover:bg-[#242C2A]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="border-t border-[#E2E8F0] dark:border-[#2A3331] pt-1">
        <button
          type="button"
          role="menuitem"
          onClick={() => {
            onClose();
            void logout();
          }}
          className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/50 flex items-center gap-2.5 transition-colors"
        >
          <LogOut className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>Sign Out</span>
        </button>
      </div>
    </div>
  );

  if (anchorRect && typeof document !== 'undefined') {
    return createPortal(menuContent, document.body);
  }
  return menuContent;
};

interface AccountSecurityModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const AccountSecurityModal: React.FC<AccountSecurityModalProps> = ({ isOpen, onClose }) => {
  const securityModalRef = useModalFocusTrap(isOpen, onClose);
  if (!isOpen || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[1px]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={securityModalRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="account-security-modal-title"
        className="w-full max-w-xl bg-white dark:bg-[#171D1B] border border-[#D8E0DD] dark:border-[#34403C] rounded-2xl shadow-xl overflow-hidden"
      >
        <div className="px-5 py-3.5 border-b border-[#D8E0DD] dark:border-[#34403C] flex items-center justify-between">
          <h2
            id="account-security-modal-title"
            className="text-sm font-bold text-[#18211F] dark:text-[#F1F5F3]"
          >
            Account Security
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close account security dialog"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-[#52605C] dark:text-[#AFBBB7] hover:bg-[#F1F5F3] dark:hover:bg-[#202825]"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
        <div className="p-5">
          <AccountSecurity variant="panel" />
        </div>
      </div>
    </div>,
    document.body
  );
};
