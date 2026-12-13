import React, { useState, useRef, useEffect } from 'react';
import {
  Search,
  Plus,
  Phone,
  Upload,
  Menu,
  X,
  RefreshCw,
  ChevronDown,
  Building2,
  Sun,
  Moon,
} from 'lucide-react';
import { useAuth, usePolicy } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { AvatarBadge } from '../common/AvatarBadge';
import {
  AccountMenuPanel,
  AccountSecurityModal,
  getRoleBadgeLabel,
  getWorkspaceLabel,
} from './AccountMenuPanel';
import {
  SLASH_SHORTCUT_STORAGE_KEY,
  useSlashShortcutPreference,
} from '../../utils/useSlashShortcutPreference';

export { SLASH_SHORTCUT_STORAGE_KEY };

interface TopBarProps {
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onOpenMobileSidebar: () => void;
  onOpenAddLead: () => void;
  onOpenBulkImport: () => void;
  onQuickCall: () => void;
  onRefreshData: () => void;
  onOpenSupport?: () => void;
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
  onOpenSupport,
  isRefreshing,
  hideRefreshButton = false,
  canQuickCall = true,
}) => {
  const { currentUser, securityContext, effectiveAccess } = useAuth();
  const { hasCapability, hasModule } = usePolicy();
  const { theme, toggleTheme } = useTheme();
  const { slashShortcutEnabled } = useSlashShortcutPreference();

  const [isAccountMenuOpen, setIsAccountMenuOpen] = useState(false);
  const [isSecurityModalOpen, setIsSecurityModalOpen] = useState(false);
  const [isMobileSearchOpen, setIsMobileSearchOpen] = useState(false);

  const accountTriggerRef = useRef<HTMLButtonElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const mobileSearchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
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
  }, [slashShortcutEnabled, isSecurityModalOpen]);

  const roleBadgeLabel = getRoleBadgeLabel(currentUser?.role);
  const workspaceLabel = getWorkspaceLabel(
    Boolean(currentUser?.isPlatformStaff || securityContext?.isPlatformStaff),
    securityContext?.tenantId
  );

  const canSearchLeads = hasModule('leads');
  const canImport = hasCapability('import');
  const canCreateLead = hasCapability('create');
  const allowQuickCall = canQuickCall && hasCapability('useCommunication') && hasModule('calls');
  const workspaceSubtitle = effectiveAccess?.workspaceTitle || workspaceLabel;

  return (
    <>
      <header className="h-[var(--dp-topbar-height)] bg-[#FFFFFF] dark:bg-[#171D1B] border-b border-[#D8E0DD] dark:border-[#34403C] px-3 sm:px-4 flex items-center justify-between gap-2 shrink-0 z-30">
        {/* Left: Mobile Menu + Workspace Identifier + Lead Search */}
        <div className="flex items-center gap-2 flex-1 min-w-0">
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

          {/* Desktop Lead-Scoped Search (only when user has customer record access) */}
          {canSearchLeads ? (
            <>
              <div className="hidden sm:flex items-center relative flex-1 max-w-md min-w-[180px]">
                <Search
                  className="w-3.5 h-3.5 text-[#64748B] dark:text-[#94A3B8] absolute left-2.5 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  ref={searchInputRef}
                  id="topbar-search-input"
                  type="search"
                  value={searchQuery}
                  onChange={(e) => onSearchChange(e.target.value)}
                  placeholder="Search customers by name, phone, or email..."
                  aria-label="Search leads"
                  title={
                    slashShortcutEnabled
                      ? 'Search customers (Press "/" to focus; configurable in Account menu)'
                      : 'Search customers ("/" shortcut disabled in Account menu)'
                  }
                  className="w-full h-[var(--dp-control-height)] pl-8 pr-10 rounded-lg bg-[#F8FAF9] dark:bg-[#111514] border border-[#CBD5E1] dark:border-[#334155] text-xs text-[#0F172A] dark:text-[#F1F5F9] placeholder:text-[#64748B] dark:placeholder:text-[#94A3B8] focus:outline-none focus:ring-2 focus:ring-[#00695C] dark:focus:ring-[#80D5C4] focus:border-transparent transition-colors"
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
            </>
          ) : (
            <div className="flex items-center gap-2 text-xs text-[#475569] dark:text-[#94A3B8] truncate">
              <span className="font-semibold text-[#0F172A] dark:text-[#F1F5F9] truncate">
                {workspaceSubtitle}
              </span>
              <span className="hidden sm:inline text-[#64748B] dark:text-[#94A3B8]">·</span>
              <span className="hidden sm:inline truncate">{roleBadgeLabel}</span>
            </div>
          )}
        </div>

        {/* Right: Primary Action + Utility Controls + Mobile/Tablet Account Menu (Desktop Account Menu lives in Sidebar Region C) */}
        <div className="flex items-center gap-1.5 shrink-0">
          {allowQuickCall && (
            <button
              id="btn-quick-call"
              type="button"
              onClick={onQuickCall}
              className="hidden md:inline-flex items-center gap-1.5 h-[var(--dp-control-height)] px-2.5 rounded-lg border border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#1B2120] hover:bg-[#F8FAF9] dark:hover:bg-[#242C2A] text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] whitespace-nowrap shrink-0 transition-colors"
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
              className="hidden xl:inline-flex items-center gap-1.5 h-[var(--dp-control-height)] px-2.5 rounded-lg border border-[#CBD5E1] dark:border-[#334155] bg-white dark:bg-[#1B2120] hover:bg-[#F8FAF9] dark:hover:bg-[#242C2A] text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] whitespace-nowrap shrink-0 transition-colors"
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
              className="inline-flex items-center gap-1.5 h-[var(--dp-control-height)] px-3 rounded-lg bg-[#00695C] hover:bg-[#005449] text-white text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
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
              className="min-h-[44px] min-w-[44px] md:min-h-[var(--dp-control-height)] md:min-w-[var(--dp-control-height)] flex items-center justify-center rounded-lg text-[#52605C] dark:text-[#AFBBB7] hover:bg-[#F1F5F3] dark:hover:bg-[#202825] hover:text-[#18211F] dark:hover:text-[#F1F5F3] disabled:opacity-50 transition-colors"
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
            className="min-h-[44px] min-w-[44px] md:min-h-[var(--dp-control-height)] md:min-w-[var(--dp-control-height)] flex items-center justify-center rounded-lg text-[#52605C] dark:text-[#AFBBB7] hover:bg-[#F1F5F3] dark:hover:bg-[#202825] hover:text-[#18211F] dark:hover:text-[#F1F5F3] transition-colors"
          >
            {theme === 'dark' ? (
              <Sun className="w-4 h-4 text-amber-400" aria-hidden="true" />
            ) : (
              <Moon className="w-4 h-4" aria-hidden="true" />
            )}
          </button>

          {/* Mobile & Tablet Account Menu (< lg only; on lg+ desktop, account menu lives in Sidebar Region C) */}
          <div className="relative lg:hidden">
            <button
              ref={accountTriggerRef}
              id="btn-user-account-menu"
              type="button"
              onClick={() => setIsAccountMenuOpen((o) => !o)}
              aria-expanded={isAccountMenuOpen}
              aria-haspopup="menu"
              className="flex items-center gap-1.5 min-h-[44px] md:min-h-[var(--dp-control-height)] h-[var(--dp-control-height)] pl-1.5 pr-2 rounded-lg border border-[#E2E8F0] dark:border-[#334155] hover:bg-[#F8FAF9] dark:hover:bg-[#1B2120] transition-colors"
            >
              <span aria-hidden="true" className="shrink-0">
                <AvatarBadge name={currentUser?.name || 'User'} size="sm" />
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

            <AccountMenuPanel
              isOpen={isAccountMenuOpen}
              onClose={() => setIsAccountMenuOpen(false)}
              onOpenSecurityModal={() => setIsSecurityModalOpen(true)}
              onOpenSupport={onOpenSupport}
              triggerRef={accountTriggerRef}
            />
          </div>
        </div>
      </header>

      {/* Mobile Search Bar Drawer */}
      {canSearchLeads && isMobileSearchOpen && (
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

      <AccountSecurityModal
        isOpen={isSecurityModalOpen}
        onClose={() => setIsSecurityModalOpen(false)}
      />
    </>
  );
};
