import React, { useState, useRef, useEffect } from 'react';
import {
  Search,
  Plus,
  Phone,
  Upload,
  Menu,
  X,
  RefreshCw,
  LogOut,
  ChevronDown,
  Building2,
  Sun,
  Moon,
  ShieldCheck,
  Keyboard,
} from 'lucide-react';
import { useAuth, usePolicy } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { AvatarBadge } from '../common/AvatarBadge';
import { AccountSecurity } from '../auth/AccountSecurity';
import { useModalFocusTrap } from '../../utils/useModalFocusTrap';

export const SLASH_SHORTCUT_STORAGE_KEY = 'dialpulse_slash_shortcut_enabled';

interface TopBarProps {
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onOpenMobileSidebar: () => void;
  onOpenAddLead: () => void;
  onOpenBulkImport: () => void;
  onQuickCall: () => void;
  onRefreshData: () => void;
  isRefreshing: boolean;
  hideRefreshButton?: boolean;
  canQuickCall?: boolean;
}

export const TopBar: React.FC<TopBarProps> = ({
  searchQuery,
  onSearchChange,
  onOpenMobileSidebar,
  onOpenAddLead,
  onOpenBulkImport,
  onQuickCall,
  onRefreshData,
  isRefreshing,
  hideRefreshButton = false,
  canQuickCall = true,
}) => {
  const { currentUser, logout, securityContext } = useAuth();
  const { can } = usePolicy();
  const { theme, toggleTheme } = useTheme();
  const [isAccountMenuOpen, setIsAccountMenuOpen] = useState(false);
  const [isSecurityModalOpen, setIsSecurityModalOpen] = useState(false);
  const [isMobileSearchOpen, setIsMobileSearchOpen] = useState(false);

  // WCAG 2.1.4 Character Key Shortcuts: allow disabling the single-character "/" shortcut
  const [slashShortcutEnabled, setSlashShortcutEnabled] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    try {
      const saved = window.localStorage.getItem(SLASH_SHORTCUT_STORAGE_KEY);
      return saved === null ? true : saved !== 'false';
    } catch {
      return true;
    }
  });

  const dropdownRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const mobileSearchInputRef = useRef<HTMLInputElement>(null);
  const securityModalRef = useModalFocusTrap(isSecurityModalOpen, () => setIsSecurityModalOpen(false));

  const toggleSlashShortcut = () => {
    setSlashShortcutEnabled((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SLASH_SHORTCUT_STORAGE_KEY, next ? 'true' : 'false');
      } catch {
        // Ignore storage restrictions
      }
      return next;
    });
  };

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setIsAccountMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isAccountMenuOpen) {
        setIsAccountMenuOpen(false);
        return;
      }
      if (!slashShortcutEnabled) return;
      if (
        e.key === '/' &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !isSecurityModalOpen &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA' &&
        document.activeElement?.tagName !== 'SELECT' &&
        !(document.activeElement as HTMLElement)?.isContentEditable &&
        !document.querySelector('[role="dialog"][aria-modal="true"]')
      ) {
        e.preventDefault();
        if (searchInputRef.current && searchInputRef.current.offsetParent !== null) {
          searchInputRef.current.focus();
        } else {
          setIsMobileSearchOpen(true);
          setTimeout(() => mobileSearchInputRef.current?.focus(), 60);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isAccountMenuOpen, slashShortcutEnabled, isSecurityModalOpen]);

  const roleBadgeLabel =
    currentUser?.role === 'owner'
      ? 'Owner'
      : currentUser?.role === 'cto'
      ? 'CTO'
      : currentUser?.role === 'it'
      ? 'IT Admin'
      : currentUser?.role === 'tl_head'
      ? 'TL Head'
      : currentUser?.role === 'tl'
      ? 'Team Lead'
      : currentUser?.role === 'platform_admin'
      ? 'Platform Admin'
      : currentUser?.role === 'platform_support'
      ? 'Platform Support'
      : currentUser?.role === 'platform_security'
      ? 'Platform Security'
      : 'Telecaller';

  const workspaceLabel = currentUser?.isPlatformStaff
    ? 'Platform'
    : securityContext?.tenantId === 'tenant-zenith'
    ? 'Zenith EdTech'
    : 'Apex Realty';

  const canImport = can('leads:import') || can('REASSIGN');
  const canCreateLead = can('leads:create') || can('EDIT');

  return (
    <>
      <header className="h-14 bg-[#FFFFFF] dark:bg-[#171D1B] border-b border-[#D8E0DD] dark:border-[#34403C] px-3 sm:px-5 flex items-center justify-between gap-2.5 shrink-0 z-30">
        {/* Left: Mobile Menu + Workspace Identifier + Lead Search */}
        <div className="flex items-center gap-2.5 flex-1 min-w-0">
          <button
            id="btn-open-sidebar"
            type="button"
            onClick={onOpenMobileSidebar}
            aria-label="Open navigation menu"
            className="lg:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-[#334155] dark:text-[#CBD5E1] hover:bg-[#F1F5F4] dark:hover:bg-[#1B2120]"
          >
            <Menu className="w-5 h-5" aria-hidden="true" />
          </button>

          {/* Compact Workspace Identifier (unboxed enterprise styling) */}
          <div className="hidden md:flex items-center gap-1.5 text-xs text-[#475569] dark:text-[#94A3B8] shrink-0 pr-2 border-r border-[#E2E8F0] dark:border-[#2A3331]">
            <Building2 className="w-3.5 h-3.5 text-[#00695C] dark:text-[#80D5C4]" aria-hidden="true" />
            <span className="font-semibold text-[#0F172A] dark:text-[#F1F5F9] max-w-[140px] truncate">
              {workspaceLabel}
            </span>
          </div>

          {/* Desktop Lead-Scoped Search */}
          <div className="hidden sm:flex items-center relative flex-1 max-w-md min-w-[180px]">
            <Search
              className="w-4 h-4 text-[#64748B] dark:text-[#94A3B8] absolute left-3 pointer-events-none"
              aria-hidden="true"
            />
            <input
              ref={searchInputRef}
              id="topbar-search-input"
              type="search"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="Search leads by name, phone, or email..."
              aria-label="Search leads"
              title={
                slashShortcutEnabled
                  ? 'Search leads (Press "/" to focus; configurable in Account menu)'
                  : 'Search leads ("/" shortcut disabled in Account menu)'
              }
              className="w-full h-9 pl-9 pr-12 rounded-lg bg-[#F8FAF9] dark:bg-[#111514] border border-[#CBD5E1] dark:border-[#334155] text-xs text-[#0F172A] dark:text-[#F1F5F9] placeholder:text-[#64748B] dark:placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#00695C] dark:focus:ring-[#80D5C4] focus:border-transparent transition-colors"
            />
            {searchQuery ? (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                aria-label="Clear lead search"
                className="absolute right-2 p-1 rounded text-[#64748B] hover:text-[#0F172A] dark:hover:text-white"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            ) : slashShortcutEnabled ? (
              <kbd
                aria-hidden="true"
                className="hidden md:inline-flex items-center justify-center absolute right-2.5 px-1.5 py-0.5 text-[10px] font-mono font-semibold text-[#475569] dark:text-[#94A3B8] bg-white dark:bg-[#1B2120] border border-[#CBD5E1] dark:border-[#334155] rounded"
              >
                /
              </kbd>
            ) : null}
          </div>

          {/* Mobile Search Toggle */}
          <button
            type="button"
            onClick={() => {
              setIsMobileSearchOpen((v) => !v);
              setTimeout(() => mobileSearchInputRef.current?.focus(), 60);
            }}
            aria-label="Search leads"
            className="sm:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-[#475569] dark:text-[#94A3B8] hover:bg-[#F1F5F4] dark:hover:bg-[#1B2120]"
          >
            <Search className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Right: Single Primary Action + Utility Controls + User Account Menu */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {canQuickCall && (
            <button
              id="btn-quick-call"
              type="button"
              onClick={onQuickCall}
              className="hidden md:inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#1B2120] hover:bg-[#F8FAF9] dark:hover:bg-[#242C2A] text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] whitespace-nowrap shrink-0 transition-colors"
            >
              <Phone className="w-3.5 h-3.5 text-[#00695C] dark:text-[#80D5C4]" aria-hidden="true" />
              <span>Quick Call</span>
            </button>
          )}

          {canImport && (
            <button
              id="btn-import-csv-topbar"
              type="button"
              onClick={onOpenBulkImport}
              className="hidden xl:inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#1B2120] hover:bg-[#F8FAF9] dark:hover:bg-[#242C2A] text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] whitespace-nowrap shrink-0 transition-colors"
            >
              <Upload className="w-3.5 h-3.5 text-[#475569] dark:text-[#94A3B8]" aria-hidden="true" />
              <span>Import CSV</span>
            </button>
          )}

          {canCreateLead && (
            <button
              id="btn-add-lead-topbar"
              type="button"
              onClick={onOpenAddLead}
              className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-[#00695C] hover:bg-[#005449] text-white text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="sr-only sm:not-sr-only">Add Lead</span>
            </button>
          )}

          {/* Utility Refresh (hidden on Dashboard where the consolidated refresh control lives) */}
          {!hideRefreshButton && (
            <button
              id="btn-refresh-topbar"
              type="button"
              onClick={onRefreshData}
              disabled={isRefreshing}
              aria-label="Refresh workspace records"
              title="Refresh workspace records"
              className="min-h-[44px] min-w-[44px] sm:min-h-[40px] sm:min-w-[40px] flex items-center justify-center rounded-lg text-[#52605C] dark:text-[#AFBBB7] hover:bg-[#F1F5F3] dark:hover:bg-[#202825] hover:text-[#18211F] dark:hover:text-[#F1F5F3] disabled:opacity-50 transition-colors"
            >
              <RefreshCw
                className={`w-4 h-4 ${isRefreshing ? 'motion-safe:animate-spin text-[#00695C] dark:text-[#80D5C4]' : ''}`}
                aria-hidden="true"
              />
            </button>
          )}

          {/* Theme Toggle */}
          <button
            id="btn-theme-toggle"
            type="button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            className="min-h-[44px] min-w-[44px] sm:min-h-[40px] sm:min-w-[40px] flex items-center justify-center rounded-lg text-[#52605C] dark:text-[#AFBBB7] hover:bg-[#F1F5F3] dark:hover:bg-[#202825] hover:text-[#18211F] dark:hover:text-[#F1F5F3] transition-colors"
          >
            {theme === 'dark' ? (
              <Sun className="w-4 h-4 text-amber-400" aria-hidden="true" />
            ) : (
              <Moon className="w-4 h-4" aria-hidden="true" />
            )}
          </button>

          {/* User Account Menu (contains Account Security MFA + Keyboard Shortcut Preferences + Sign Out) */}
          <div className="relative" ref={dropdownRef}>
            <button
              id="btn-user-account-menu"
              type="button"
              onClick={() => setIsAccountMenuOpen((o) => !o)}
              aria-expanded={isAccountMenuOpen}
              aria-haspopup="menu"
              className="flex items-center gap-2 h-9 pl-1.5 pr-2.5 rounded-lg border border-[#E2E8F0] dark:border-[#334155] hover:bg-[#F8FAF9] dark:hover:bg-[#1B2120] transition-colors"
            >
              <span aria-hidden="true" className="shrink-0">
                <AvatarBadge
                  name={currentUser?.name || 'User'}
                  size="sm"
                />
              </span>
              <div className="hidden sm:flex flex-col items-start text-left leading-tight">
                <span className="text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] max-w-[110px] truncate">
                  {currentUser?.name || 'Account'}
                </span>
                <span className="text-[10px] text-[#475569] dark:text-[#94A3B8]">
                  {roleBadgeLabel}
                </span>
              </div>
              <span className="sr-only">User account and role menu</span>
              <ChevronDown className="w-3.5 h-3.5 text-[#64748B] dark:text-[#94A3B8]" aria-hidden="true" />
            </button>

            {isAccountMenuOpen && (
              <div
                role="menu"
                aria-label="Account options"
                className="absolute right-0 mt-2 w-72 rounded-xl bg-white dark:bg-[#161A19] border border-[#E2E8F0] dark:border-[#334155] shadow-lg py-2 z-50"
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
                      setIsAccountMenuOpen(false);
                      setIsSecurityModalOpen(true);
                    }}
                    className="w-full px-3.5 py-2.5 text-left text-xs font-medium text-[#0F172A] dark:text-[#F1F5F9] hover:bg-[#F8FAF9] dark:hover:bg-[#1B2120] flex items-center gap-2.5"
                  >
                    <ShieldCheck className="w-4 h-4 text-[#00695C] dark:text-[#80D5C4]" aria-hidden="true" />
                    <div>
                      <div className="font-semibold">Account security (MFA)</div>
                      <div className="text-[11px] text-[#475569] dark:text-[#94A3B8]">
                        Authenticator app &amp; recovery codes
                      </div>
                    </div>
                  </button>

                  <button
                    id="btn-toggle-slash-shortcut"
                    type="button"
                    role="menuitemcheckbox"
                    aria-checked={slashShortcutEnabled}
                    onClick={toggleSlashShortcut}
                    className="w-full px-3.5 py-2.5 text-left text-xs font-medium text-[#0F172A] dark:text-[#F1F5F9] hover:bg-[#F8FAF9] dark:hover:bg-[#1B2120] flex items-center justify-between gap-2"
                  >
                    <span className="flex items-center gap-2.5">
                      <Keyboard className="w-4 h-4 text-[#475569] dark:text-[#94A3B8]" aria-hidden="true" />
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
                </div>

                <div className="border-t border-[#E2E8F0] dark:border-[#2A3331] pt-1">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setIsAccountMenuOpen(false);
                      void logout();
                    }}
                    className="w-full px-3.5 py-2.5 text-left text-xs font-semibold text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/50 flex items-center gap-2.5"
                  >
                    <LogOut className="w-4 h-4" aria-hidden="true" />
                    <span>Sign Out</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Mobile Search Bar Drawer */}
      {isMobileSearchOpen && (
        <div className="sm:hidden px-3 py-2 bg-white dark:bg-[#161A19] border-b border-[#E2E8F0] dark:border-[#2A3331] flex items-center gap-2 shrink-0">
          <Search className="w-4 h-4 text-[#64748B] shrink-0" aria-hidden="true" />
          <input
            ref={mobileSearchInputRef}
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Search leads..."
            aria-label="Search leads"
            className="flex-1 h-9 bg-transparent text-sm text-[#0F172A] dark:text-[#F1F5F9] focus:outline-none"
          />
          <button
            type="button"
            onClick={() => {
              onSearchChange('');
              setIsMobileSearchOpen(false);
            }}
            aria-label="Close lead search"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-[#52605C] dark:text-[#AFBBB7]"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Account Security Modal (moved out of persistent page banner into User Account Menu) */}
      {isSecurityModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-[1px]"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setIsSecurityModalOpen(false);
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
                onClick={() => setIsSecurityModalOpen(false)}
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
        </div>
      )}
    </>
  );
};
