import React, { useState, useEffect, useMemo } from 'react';
import {
  LayoutDashboard,
  Users,
  PhoneCall,
  MessageSquare,
  BarChart3,
  Settings,
  X,
  HelpCircle,
  GitBranch,
  ChevronLeft,
  ChevronRight,
  Trophy,
  Compass,
  ShieldCheck,
  Activity,
  Server,
  Landmark,
} from 'lucide-react';
import { useAuth, usePolicy } from '../../context/AuthContext';
import { useModalFocusTrap } from '../../utils/useModalFocusTrap';
import { AppViewId, NavSectionId, canShowNavItem } from '../../utils/navigation';

const SIDEBAR_COMPACT_STORAGE_KEY = 'dialpulse_sidebar_compact';

interface SidebarProps {
  currentView: AppViewId | '';
  onViewChange: (view: AppViewId) => void;
  isOpenMobile: boolean;
  onCloseMobile: () => void;
  callbacksDueCount?: number;
  openTicketsCount?: number;
  leadsCount?: number;
}

interface NavItem {
  id: AppViewId;
  label: string;
  icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
  badge?: number;
  badgeLabel?: string;
  badgeTone?: 'primary' | 'amber' | 'neutral';
}

interface NavGroup {
  section: NavSectionId;
  items: NavItem[];
}

export const Sidebar: React.FC<SidebarProps> = ({
  currentView,
  onViewChange,
  isOpenMobile,
  onCloseMobile,
  callbacksDueCount = 0,
  openTicketsCount = 0,
  leadsCount = 0,
}) => {
  const { currentUser, securityContext } = useAuth();
  const { can } = usePolicy();
  const isPlatformStaff = Boolean(currentUser?.isPlatformStaff || securityContext?.isPlatformStaff);
  const mobileDrawerRef = useModalFocusTrap(isOpenMobile, onCloseMobile);

  // Default to expanded, clearly labeled desktop sidebar on lg+ (>=1024px).
  // Retain user-controlled compact mode persisted in localStorage.
  const [isCollapsed, setIsCollapsed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem(SIDEBAR_COMPACT_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(SIDEBAR_COMPACT_STORAGE_KEY, isCollapsed ? 'true' : 'false');
    } catch {
      // Ignore storage quota or private browsing restrictions
    }
  }, [isCollapsed]);

  const rawGroups: NavGroup[] = useMemo(
    () => [
      ...(isPlatformStaff
        ? [
            {
              section: 'Platform' as NavSectionId,
              items: [
                {
                  id: 'platform' as AppViewId,
                  label: 'Platform Operations',
                  icon: Server,
                },
              ],
            },
          ]
        : []),
      {
        section: 'Workspace',
        items: [
          { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
          { id: 'home', label: 'Getting Started', icon: Compass },
        ],
      },
      {
        section: 'Lead Management',
        items: [
          {
            id: 'leads',
            label: 'Leads',
            icon: Users,
            badge: leadsCount > 0 ? leadsCount : undefined,
            badgeTone: 'neutral',
          },
          { id: 'pipeline', label: 'Pipeline', icon: GitBranch },
          { id: 'loan-products', label: 'Loan Products', icon: Landmark },
        ],
      },
      {
        section: 'Communication',
        items: [
          {
            id: 'calls',
            label: 'Calls',
            icon: PhoneCall,
            badge: callbacksDueCount > 0 ? callbacksDueCount : undefined,
            badgeLabel: callbacksDueCount > 0 ? `${callbacksDueCount} due` : undefined,
            badgeTone: 'amber',
          },
          { id: 'whatsapp', label: 'Messages', icon: MessageSquare },
        ],
      },
      {
        section: 'Operations',
        items: [
          { id: 'reports', label: 'Reports', icon: BarChart3 },
          { id: 'leaderboard', label: 'Leaderboard', icon: Trophy },
          {
            id: 'support',
            label: 'Support',
            icon: HelpCircle,
            badge: openTicketsCount > 0 ? openTicketsCount : undefined,
            badgeTone: 'amber',
          },
          { id: 'compliance', label: 'Compliance', icon: ShieldCheck },
        ],
      },
      {
        section: 'Administration',
        items: [
          { id: 'activity', label: 'Activity & Audit', icon: Activity },
          { id: 'settings', label: 'Settings', icon: Settings },
        ],
      },
    ],
    [isPlatformStaff, leadsCount, callbacksDueCount, openTicketsCount]
  );

  // Filter out unauthorized routes based on role & effective permissions
  const visibleGroups = useMemo(() => {
    return rawGroups
      .map((group) => ({
        ...group,
        items: group.items.filter((item) => canShowNavItem(item.id, securityContext, can)),
      }))
      .filter((group) => group.items.length > 0);
  }, [rawGroups, securityContext, can]);

  const handleNavClick = (id: AppViewId) => {
    onViewChange(id);
    onCloseMobile();
  };

  const renderBadge = (item: NavItem, compact: boolean) => {
    if (!item.badge && !item.badgeLabel) return null;
    if (compact) {
      return (
        <span
          aria-hidden="true"
          className={`absolute top-1.5 right-1.5 w-2 h-2 rounded-full ${
            item.badgeTone === 'amber' ? 'bg-amber-600 dark:bg-amber-400' : 'bg-[#00695C] dark:bg-[#80D5C4]'
          }`}
        />
      );
    }
    const text = item.badgeLabel ?? String(item.badge);
    const toneClass =
      item.badgeTone === 'amber'
        ? 'bg-amber-100 text-amber-900 dark:bg-amber-950/80 dark:text-amber-200'
        : 'bg-[#F1F5F4] text-[#475569] dark:bg-[#202726] dark:text-[#CBD5E1]';
    return (
      <span
        className={`ml-auto shrink-0 px-2 py-0.5 rounded-md text-[11px] font-semibold tabular-nums ${toneClass}`}
      >
        {text}
      </span>
    );
  };

  const renderNavSections = (compact: boolean) => (
    <nav aria-label="Workspace navigation" className="flex-1 overflow-y-auto px-2.5 py-3 space-y-4">
      {visibleGroups.map((group) => (
        <div key={group.section} className="space-y-1">
          {!compact ? (
            <div className="px-2.5 pb-1 text-[10px] font-bold uppercase tracking-wider text-[#475569] dark:text-[#94A3B8]">
              {group.section}
            </div>
          ) : (
            <div className="h-px mx-2 my-1.5 bg-[#E2E8F0] dark:bg-[#2A3331]" aria-hidden="true" />
          )}

          {group.items.map((item) => {
            const Icon = item.icon;
            const isActive = currentView === item.id;
            const accessibleLabel = item.badgeLabel
              ? `${item.label} (${item.badgeLabel})`
              : item.badge
              ? `${item.label} (${item.badge})`
              : item.label;

            return (
              <div key={item.id} className="relative group/nav">
                <button
                  id={`sidebar-nav-${item.id}`}
                  type="button"
                  onClick={() => handleNavClick(item.id)}
                  aria-current={isActive ? 'page' : undefined}
                  aria-label={compact ? accessibleLabel : undefined}
                  title={compact ? accessibleLabel : undefined}
                  className={`relative w-full min-h-[40px] flex items-center rounded-lg text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00695C] dark:focus-visible:ring-[#80D5C4] ${
                    compact ? 'justify-center px-2 py-2' : 'gap-2.5 px-2.5 py-2'
                  } ${
                    isActive
                      ? 'bg-[#CCE8E1] dark:bg-[#004F46] text-[#00201B] dark:text-[#A3F2E4] font-semibold'
                      : 'text-[#334155] dark:text-[#CBD5E1] hover:bg-[#F1F5F4] dark:hover:bg-[#1B2120] hover:text-[#0F172A] dark:hover:text-[#F1F5F9]'
                  }`}
                >
                  <Icon
                    className={`w-[18px] h-[18px] shrink-0 ${
                      isActive
                        ? 'text-[#00695C] dark:text-[#80D5C4]'
                        : 'text-[#475569] dark:text-[#94A3B8]'
                    }`}
                    aria-hidden={true}
                  />
                  {!compact && <span className="truncate">{item.label}</span>}
                  {renderBadge(item, compact)}
                </button>

                {/* Visible hover/focus tooltip when in compact desktop mode */}
                {compact && (
                  <div
                    role="tooltip"
                    className="pointer-events-none absolute left-full top-1/2 -translate-y-1/2 ml-2 px-2.5 py-1 rounded-md bg-[#0F172A] dark:bg-[#F1F5F9] text-white dark:text-[#0F172A] text-xs font-medium whitespace-nowrap shadow-md opacity-0 group-hover/nav:opacity-100 group-focus-within/nav:opacity-100 transition-opacity z-50"
                  >
                    {accessibleLabel}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ))}
    </nav>
  );

  return (
    <>
      {/* Desktop Persistent Sidebar — expanded (w-64) by default on lg+ */}
      <aside
        id="app-sidebar"
        aria-label="Primary sidebar"
        data-collapsed={isCollapsed ? 'true' : 'false'}
        className={`hidden lg:flex flex-col shrink-0 h-full bg-[#FFFFFF] dark:bg-[#161A19] border-r border-[#E2E8F0] dark:border-[#2A3331] transition-[width] duration-200 ${
          isCollapsed ? 'w-[72px]' : 'w-64'
        }`}
      >
        {/* Brand Header */}
        <div
          className={`h-14 px-3.5 border-b border-[#E2E8F0] dark:border-[#2A3331] flex items-center shrink-0 ${
            isCollapsed ? 'justify-center' : 'justify-between'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#00695C] text-white flex items-center justify-center shrink-0">
              <PhoneCall className="w-4 h-4" aria-hidden="true" />
            </div>
            {!isCollapsed && (
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="font-heading font-bold text-sm text-[#0F172A] dark:text-[#F1F5F9] tracking-tight truncate">
                    DialPulse
                  </span>
                  <span className="text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-[#CCE8E1] dark:bg-[#004F46] text-[#00201B] dark:text-[#A3F2E4]">
                    CRM
                  </span>
                </div>
                <p className="text-[11px] text-[#475569] dark:text-[#94A3B8] truncate leading-tight">
                  Client Operations
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Navigation Links */}
        {renderNavSections(isCollapsed)}

        {/* User-controlled Compact Mode Toggle */}
        <div className="p-2.5 border-t border-[#E2E8F0] dark:border-[#2A3331] shrink-0">
          <button
            id="btn-toggle-sidebar-compact"
            type="button"
            onClick={() => setIsCollapsed((prev) => !prev)}
            aria-expanded={!isCollapsed}
            aria-label={isCollapsed ? 'Expand sidebar' : 'Compact sidebar'}
            title={isCollapsed ? 'Expand sidebar' : 'Compact sidebar'}
            className={`w-full min-h-[40px] flex items-center rounded-lg text-xs font-medium text-[#475569] dark:text-[#94A3B8] hover:bg-[#F1F5F4] dark:hover:bg-[#1B2120] hover:text-[#0F172A] dark:hover:text-[#F1F5F9] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00695C] ${
              isCollapsed ? 'justify-center px-2' : 'justify-between px-3'
            }`}
          >
            {!isCollapsed && <span>Compact sidebar</span>}
            {isCollapsed ? (
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
            ) : (
              <ChevronLeft className="w-4 h-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </aside>

      {/* Mobile & Tablet Drawer */}
      {isOpenMobile && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-[1px]"
            aria-hidden="true"
            onClick={onCloseMobile}
          />
          <div
            ref={mobileDrawerRef}
            role="dialog"
            aria-modal="true"
            aria-label="Mobile navigation drawer"
            className="relative z-10 w-72 max-w-[85vw] h-full bg-[#FFFFFF] dark:bg-[#161A19] border-r border-[#E2E8F0] dark:border-[#2A3331] flex flex-col shadow-xl"
          >
            <div className="h-14 px-4 border-b border-[#E2E8F0] dark:border-[#2A3331] flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-[#00695C] text-white flex items-center justify-center">
                  <PhoneCall className="w-4 h-4" aria-hidden="true" />
                </div>
                <div>
                  <span className="font-heading font-bold text-sm text-[#0F172A] dark:text-[#F1F5F9]">
                    DialPulse CRM
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={onCloseMobile}
                aria-label="Close navigation drawer"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-[#475569] dark:text-[#94A3B8] hover:bg-[#F1F5F4] dark:hover:bg-[#1B2120]"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>
            {renderNavSections(false)}
          </div>
        </div>
      )}
    </>
  );
};
