import React, { useState, useRef, useEffect } from 'react';
import {
  Menu,
  PhoneCall,
  Upload,
  Plus,
  RefreshCw,
  Sun,
  Moon,
  ChevronDown,
  LogOut,
  Building2,
  ShieldCheck
} from 'lucide-react';
import { useAuth, usePolicy } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { UserRole } from '../../types';
import { SearchInput } from '../ui/SearchInput';
import { Button } from '../ui/Button';
import { StatusBadge } from '../ui/Badge';

interface TopBarProps {
  onOpenMobileSidebar?: () => void;
  onOpenAddLead: () => void;
  onOpenBulkImport: () => void;
  onQuickCall?: () => void;
  onSearchChange: (query: string) => void;
  searchQuery: string;
  onRefreshData?: () => void;
  isRefreshing?: boolean;
}

function formatWorkspaceLabel(tenantId?: string | null, isPlatformStaff?: boolean, impersonating?: boolean): string {
  if (isPlatformStaff && !impersonating) {
    return 'Platform Operations';
  }
  if (!tenantId) {
    return 'CRM Workspace';
  }
  return tenantId
    .replace(/^tenant[-_]/i, '')
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ') || 'CRM Workspace';
}

export const TopBar: React.FC<TopBarProps> = ({
  onOpenMobileSidebar = () => {},
  onOpenAddLead,
  onOpenBulkImport,
  onQuickCall = () => {},
  onSearchChange,
  searchQuery,
  onRefreshData = () => {},
  isRefreshing = false
}) => {
  const { currentUser, securityContext, logout } = useAuth();
  const { can } = usePolicy();
  const { theme, toggleTheme } = useTheme();
  const [showUserMenu, setShowUserMenu] = useState(false);
  const userMenuRef = useRef<HTMLDivElement>(null);

  const canCreateLead = can('leads:create') || can('EDIT');
  const canImportLeads = can('leads:import') || can('REASSIGN');

  // Global "/" shortcut focuses the TopBar search input when not typing in a form field
  useEffect(() => {
    const handleGlobalShortcut = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      const searchEl = document.getElementById('topbar-search-input') as HTMLInputElement | null;
      if (searchEl) {
        e.preventDefault();
        searchEl.focus();
        searchEl.select();
      }
    };
    window.addEventListener('keydown', handleGlobalShortcut);
    return () => window.removeEventListener('keydown', handleGlobalShortcut);
  }, []);

  useEffect(() => {
    if (!showUserMenu) return;
    const handleOutside = (e: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(e.target as Node)) {
        setShowUserMenu(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowUserMenu(false);
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleKey);
    };
  }, [showUserMenu]);

  const getRoleDisplayName = (role?: UserRole) => {
    switch (role) {
      case 'owner':
        return 'Owner';
      case 'cto':
        return 'CTO';
      case 'it':
        return 'IT Admin';
      case 'tl_head':
        return 'TL Head';
      case 'tl':
        return 'Team Lead';
      case 'telecaller':
        return 'Telecaller';
      case 'platform_admin':
        return 'Platform Admin';
      case 'platform_support':
        return 'Platform Support';
      case 'platform_security':
        return 'Platform Security';
      default:
        return role || 'User';
    }
  };

  const getRoleScopeDescription = (role?: UserRole) => {
    switch (role) {
      case 'telecaller':
        return 'SELF scope (Assigned leads only)';
      case 'tl':
        return 'TEAM scope (Branch team leads & quotas)';
      case 'tl_head':
        return 'ALL_TEAMS scope (Multi-team supervision)';
      case 'it':
        return 'SYSTEM scope (Security & user accounts)';
      case 'owner':
        return 'COMPANY scope (Full tenant visibility)';
      case 'cto':
        return 'COMPANY scope (Technical governance & data)';
      case 'platform_admin':
      case 'platform_support':
      case 'platform_security':
        return 'PLATFORM scope (Cross-tenant administration)';
      default:
        return 'Role-based access boundary';
    }
  };

  const workspaceLabel = formatWorkspaceLabel(
    securityContext?.tenantId,
    securityContext?.isPlatformStaff,
    securityContext?.impersonating
  );

  return (
    <header className="h-14 sm:h-16 bg-[#FFFFFF]/95 dark:bg-[#111514]/95 backdrop-blur-md border-b border-[#E2E8F0] dark:border-[#334155] px-2.5 sm:px-6 flex items-center justify-between sticky top-0 z-30 shrink-0 transition-colors font-body select-none">
      {/* Left side: Mobile Toggle, Workspace Context & Global Search */}
      <div className="flex items-center gap-1.5 sm:gap-3 flex-1 max-w-2xl min-w-0">
        {/* Mobile menu trigger */}
        <button
          id="btn-open-sidebar"
          type="button"
          onClick={onOpenMobileSidebar}
          aria-label="Open navigation sidebar"
          className="min-w-[44px] min-h-[44px] w-11 h-11 rounded-xl flex items-center justify-center text-[#475569] dark:text-[#94A3B8] hover:bg-[#F1F5F4] dark:hover:bg-[#1E293B] lg:hidden shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00695C]"
        >
          <Menu className="w-5 h-5" aria-hidden="true" />
        </button>

        {/* Authenticated Tenant / Workspace Context */}
        <div className="hidden xl:flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#F8FAF9] dark:bg-[#161A19] border border-[#E2E8F0] dark:border-[#334155] text-xs text-[#0F172A] dark:text-[#F1F5F9] shrink-0">
          <Building2 className="w-3.5 h-3.5 text-[#00695C] dark:text-[#80D5C4]" aria-hidden="true" />
          <span className="font-semibold font-heading truncate max-w-[160px]">{workspaceLabel}</span>
          <span className="text-[#475569] dark:text-[#94A3B8]" aria-hidden="true">·</span>
          <span className="text-[#475569] dark:text-[#94A3B8] text-[11px] font-medium">
            {currentUser?.scope || (securityContext?.isPlatformStaff ? 'PLATFORM' : 'CRM')}
          </span>
        </div>

        {/* Global Search Input */}
        <div className="w-full max-w-md min-w-0 flex-1">
          <SearchInput
            id="topbar-search-input"
            value={searchQuery}
            onChange={onSearchChange}
            placeholder="Search leads..."
            aria-label="Search leads across workspace"
            shortcut="/"
            inputSize="md"
          />
        </div>
      </div>

      {/* Right side: Actions, Theme, User Menu */}
      <div className="flex items-center gap-1 sm:gap-2.5 ml-1.5 sm:ml-3 shrink-0">
        {/* Quick Call */}
        {canCreateLead && (
          <div className="hidden xl:block">
            <Button
              id="btn-quick-call"
              variant="tonal"
              size="md"
              onClick={onQuickCall}
              leftIcon={<PhoneCall className="w-4 h-4" aria-hidden="true" />}
            >
              Quick Call
            </Button>
          </div>
        )}

        {/* Import CSV */}
        {canImportLeads && (
          <div className="hidden lg:block">
            <Button
              id="btn-bulk-import"
              variant="secondary"
              size="md"
              onClick={onOpenBulkImport}
              leftIcon={<Upload className="w-4 h-4 text-[#475569] dark:text-[#94A3B8]" aria-hidden="true" />}
            >
              Import CSV
            </Button>
          </div>
        )}

        {/* Add Lead Primary Button */}
        {canCreateLead && (
          <Button
            id="btn-add-lead-topbar"
            variant="primary"
            size="md"
            onClick={onOpenAddLead}
            leftIcon={<Plus className="w-4 h-4" aria-hidden="true" />}
            className="min-h-[40px] sm:min-h-0 px-2.5 sm:px-4"
          >
            <span className="hidden sm:inline">Add Lead</span>
            <span className="sm:hidden">Add</span>
          </Button>
        )}

        {/* Refresh Button */}
        <button
          type="button"
          onClick={onRefreshData}
          disabled={isRefreshing}
          aria-label="Refresh workspace data"
          title="Refresh workspace data"
          className="hidden sm:flex sm:w-9 sm:h-9 rounded-xl items-center justify-center text-[#475569] dark:text-[#94A3B8] hover:bg-[#F1F5F4] dark:hover:bg-[#1E293B] hover:text-[#0F172A] dark:hover:text-[#F1F5F9] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00695C]"
        >
          <RefreshCw
            aria-hidden="true"
            className={`w-4 h-4 ${isRefreshing ? 'motion-safe:animate-spin text-[#00695C] dark:text-[#80D5C4]' : ''}`}
          />
        </button>

        {/* Theme Toggle */}
        <button
          id="btn-theme-toggle"
          type="button"
          onClick={toggleTheme}
          aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          title={theme === 'dark' ? 'Switch to Light Theme' : 'Switch to Dark Theme'}
          className="min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 sm:w-9 sm:h-9 rounded-xl flex items-center justify-center text-[#475569] dark:text-[#94A3B8] hover:bg-[#F1F5F4] dark:hover:bg-[#1E293B] hover:text-[#0F172A] dark:hover:text-[#F1F5F9] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00695C]"
        >
          {theme === 'dark' ? (
            <Sun className="w-4 h-4 text-amber-400" aria-hidden="true" />
          ) : (
            <Moon className="w-4 h-4 text-[#475569]" aria-hidden="true" />
          )}
        </button>

        {/* User Account / Scope Menu */}
        <div className="relative" ref={userMenuRef}>
          <button
            id="btn-user-role-dropdown"
            type="button"
            onClick={() => setShowUserMenu(!showUserMenu)}
            aria-haspopup="menu"
            aria-expanded={showUserMenu}
            className="min-h-[44px] sm:min-h-0 flex items-center gap-2 p-1 sm:p-1.5 sm:pl-2 sm:pr-3 rounded-full hover:bg-[#F1F5F4] dark:hover:bg-[#1E293B] border border-[#E2E8F0] dark:border-[#334155] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00695C]"
          >
            <span className="sr-only">User account and role menu</span>
            <div aria-hidden="true" className="w-7 h-7 rounded-full bg-[#00695C] dark:bg-[#80D5C4] text-white dark:text-[#003830] font-bold text-xs flex items-center justify-center shrink-0 overflow-hidden">
              {currentUser?.avatar ? (
                <img
                  src={currentUser.avatar}
                  alt=""
                  className="w-full h-full object-cover rounded-full"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <span>{currentUser?.name?.charAt(0) || 'U'}</span>
              )}
            </div>

            <div className="hidden md:block text-left">
              <div className="text-xs font-semibold text-[#0F172A] dark:text-[#F1F5F9] leading-tight">
                {currentUser?.name}
              </div>
              <div className="text-[11px] text-[#475569] dark:text-[#94A3B8] leading-none mt-0.5">
                {getRoleDisplayName(currentUser?.role)}
              </div>
            </div>

            <ChevronDown className="w-3.5 h-3.5 text-[#475569] dark:text-[#94A3B8] hidden sm:block" aria-hidden="true" />
          </button>

          {/* User Account Dropdown Popover */}
          {showUserMenu && (
            <div
              role="dialog"
              aria-label="User account menu"
              className="absolute right-0 mt-2 w-[min(19rem,calc(100vw-1rem))] bg-[#FFFFFF] dark:bg-[#161A19] border border-[#E2E8F0] dark:border-[#334155] rounded-[24px] shadow-xl z-50 p-4 animate-in fade-in duration-150 font-body"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center gap-3 pb-3 border-b border-[#F1F5F4] dark:border-[#202726]">
                <div className="w-10 h-10 rounded-full bg-[#CCE8E1] text-[#00201B] dark:bg-[#004F46] dark:text-[#A3F2E4] font-bold text-sm flex items-center justify-center shrink-0">
                  {currentUser?.name?.charAt(0) || 'U'}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-[#0F172A] dark:text-[#F1F5F9] truncate">
                    {currentUser?.name}
                  </p>
                  <p className="text-xs text-[#475569] dark:text-[#94A3B8] truncate">
                    {currentUser?.email}
                  </p>
                </div>
              </div>

              {/* RBAC Scope Card */}
              <div className="my-3 p-3 rounded-2xl bg-[#F8FAF9] dark:bg-[#111514] border border-[#E2E8F0] dark:border-[#334155] space-y-1.5">
                <div className="flex items-center justify-between">
                  <StatusBadge
                    status={getRoleDisplayName(currentUser?.role)}
                    tone="primary"
                    size="sm"
                  />
                  <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded-full bg-[#E2E8F0] dark:bg-[#1E293B] text-[#334155] dark:text-[#CBD5E1]">
                    {currentUser?.scope || 'WORKSPACE'} Scope
                  </span>
                </div>
                <p className="text-xs text-[#475569] dark:text-[#94A3B8] flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5 text-[#00695C] dark:text-[#80D5C4] shrink-0" aria-hidden="true" />
                  <span>{getRoleScopeDescription(currentUser?.role)}</span>
                </p>
              </div>

              {/* Sign out */}
              <button
                type="button"
                onClick={async () => {
                  setShowUserMenu(false);
                  await logout();
                }}
                className="w-full min-h-[40px] flex items-center justify-center gap-2 py-2 px-3 rounded-full text-xs font-semibold text-[#BA1A1A] dark:text-[#FFB4AB] hover:bg-[#FFDAD6]/40 dark:hover:bg-[#410002]/30 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#BA1A1A]"
              >
                <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Sign Out</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
