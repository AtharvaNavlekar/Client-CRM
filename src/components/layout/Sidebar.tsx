import React, { useState, useEffect, useMemo, useRef } from 'react';
import { motion, useReducedMotion } from 'motion/react';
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
  ChevronRight,
  Trophy,
  Compass,
  ShieldCheck,
  Activity,
  Server,
  Landmark,
} from 'lucide-react';
import { useAuth, usePolicy } from '../../context/AuthContext';
import { useTheme } from '../../context/ThemeContext';
import { useModalFocusTrap } from '../../utils/useModalFocusTrap';
import { AppViewId, NavSectionId, canShowNavItem, getRoleModuleTitle } from '../../utils/navigation';
import { AvatarBadge } from '../common/AvatarBadge';
import { SidebarTooltip } from './SidebarTooltip';
import {
  AccountMenuPanel,
  AccountSecurityModal,
  getRoleBadgeLabel,
  getWorkspaceLabel,
} from './AccountMenuPanel';

const SIDEBAR_COMPACT_STORAGE_KEY = 'dialpulse_sidebar_compact';

// Power3.inOut cubic-bezier matching the reference GSAP motion signature
const POWER3_IN_OUT: [number, number, number, number] = [0.645, 0.045, 0.355, 1];
const POWER2_OUT: [number, number, number, number] = [0.25, 0.46, 0.45, 0.94];
const POWER2_IN: [number, number, number, number] = [0.55, 0.085, 0.68, 0.53];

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
  const { currentUser, securityContext, effectiveAccess } = useAuth();
  const { can } = usePolicy();
  const { density } = useTheme();
  const prefersReducedMotion = useReducedMotion();

  const isPlatformStaff = Boolean(currentUser?.isPlatformStaff || securityContext?.isPlatformStaff);
  const mobileDrawerRef = useModalFocusTrap(isOpenMobile, onCloseMobile);

  // Desktop sidebar state: default expanded on lg+, persisted in localStorage
  const [isCollapsed, setIsCollapsed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem(SIDEBAR_COMPACT_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });

  // Bottom profile account menu & security modal state
  const [isAccountMenuOpen, setIsAccountMenuOpen] = useState(false);
  const [accountAnchorRect, setAccountAnchorRect] = useState<DOMRect | null>(null);
  const [isSecurityModalOpen, setIsSecurityModalOpen] = useState(false);
  const profileButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem(SIDEBAR_COMPACT_STORAGE_KEY, isCollapsed ? 'true' : 'false');
    } catch {
      // Ignore storage restrictions
    }
  }, [isCollapsed]);

  // Close floating profile popover when collapsing/expanding or resizing so coordinates stay aligned
  useEffect(() => {
    setIsAccountMenuOpen(false);
  }, [isCollapsed]);

  const roleBadgeLabel = getRoleBadgeLabel(currentUser?.role);
  const workspaceLabel = getWorkspaceLabel(isPlatformStaff, securityContext?.tenantId);

  // Expanded width respects density preference (220px Compact/Comfortable, 228px Spacious); collapsed is always 64px
  const expandedWidthPx = density === 'spacious' ? 228 : 220;
  const collapsedWidthPx = 64;

  const actorRole = effectiveAccess?.role || currentUser?.role;

  const rawGroups: NavGroup[] = useMemo(
    () => [
      ...(isPlatformStaff
        ? [
            {
              section: 'Platform' as NavSectionId,
              items: [
                {
                  id: 'platform' as AppViewId,
                  label: getRoleModuleTitle('platform', actorRole),
                  icon: Server,
                },
              ],
            },
          ]
        : []),
      {
        section: 'Workspace',
        items: [
          { id: 'dashboard', label: getRoleModuleTitle('dashboard', actorRole), icon: LayoutDashboard },
          { id: 'home', label: getRoleModuleTitle('home', actorRole), icon: Compass },
        ],
      },
      {
        section: 'Customer Operations',
        items: [
          {
            id: 'leads',
            label: getRoleModuleTitle('leads', actorRole),
            icon: Users,
            badge: leadsCount > 0 ? leadsCount : undefined,
            badgeTone: 'neutral',
          },
          { id: 'pipeline', label: getRoleModuleTitle('pipeline', actorRole), icon: GitBranch },
          { id: 'loan-products', label: getRoleModuleTitle('loan-products', actorRole), icon: Landmark },
        ],
      },
      {
        section: 'Communication',
        items: [
          {
            id: 'calls',
            label: getRoleModuleTitle('calls', actorRole),
            icon: PhoneCall,
            badge: callbacksDueCount > 0 ? callbacksDueCount : undefined,
            badgeLabel: callbacksDueCount > 0 ? `${callbacksDueCount} due` : undefined,
            badgeTone: 'amber',
          },
          { id: 'whatsapp', label: getRoleModuleTitle('whatsapp', actorRole), icon: MessageSquare },
        ],
      },
      {
        section: 'Oversight & Insights',
        items: [
          { id: 'leaderboard', label: getRoleModuleTitle('leaderboard', actorRole), icon: Trophy },
          { id: 'reports', label: getRoleModuleTitle('reports', actorRole), icon: BarChart3 },
          { id: 'compliance', label: getRoleModuleTitle('compliance', actorRole), icon: ShieldCheck },
          {
            id: 'support',
            label: getRoleModuleTitle('support', actorRole),
            icon: HelpCircle,
            badge: openTicketsCount > 0 ? openTicketsCount : undefined,
            badgeTone: 'amber',
          },
        ],
      },
      {
        section: 'Administration',
        items: [
          { id: 'activity', label: getRoleModuleTitle('activity', actorRole), icon: Activity },
          { id: 'settings', label: getRoleModuleTitle('settings', actorRole), icon: Settings },
        ],
      },
    ],
    [isPlatformStaff, actorRole, leadsCount, callbacksDueCount, openTicketsCount]
  );

  // Filter strictly by backend EffectiveAccessProfile primary navigation modules
  const visibleGroups = useMemo(() => {
    return rawGroups
      .map((group) => ({
        ...group,
        items: group.items.filter((item) => canShowNavItem(item.id, securityContext, can, effectiveAccess)),
      }))
      .filter((group) => group.items.length > 0);
  }, [rawGroups, securityContext, can, effectiveAccess]);

  // Precompute flat index for deterministic staggered label reveal/exit
  const flatIndexMap = useMemo(() => {
    const map = new Map<AppViewId, number>();
    let idx = 0;
    for (const g of visibleGroups) {
      for (const item of g.items) {
        map.set(item.id, idx++);
      }
    }
    return map;
  }, [visibleGroups]);

  const totalNavCount = flatIndexMap.size;

  const handleNavClick = (id: AppViewId) => {
    onViewChange(id);
    onCloseMobile();
  };

  const handleProfileClick = () => {
    if (isAccountMenuOpen) {
      setIsAccountMenuOpen(false);
      return;
    }
    if (profileButtonRef.current) {
      setAccountAnchorRect(profileButtonRef.current.getBoundingClientRect());
    }
    setIsAccountMenuOpen(true);
  };

  // Live prefers-reduced-motion check (works both on initial mount and dynamic OS/media changes)
  const [liveReducedMotion, setLiveReducedMotion] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setLiveReducedMotion(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const isReducedMotion = Boolean(prefersReducedMotion || liveReducedMotion);

  // Label animation transition helper matching reference stagger choreography
  const getLabelTransition = (index: number) => {
    if (isReducedMotion) return { duration: 0, delay: 0 };
    if (isCollapsed) {
      // Collapse: quick staggered exit (200ms, 18ms stagger) while sidebar width waits 80ms
      return {
        duration: 0.2,
        delay: Math.min(index, 12) * 0.018,
        ease: POWER2_IN,
      };
    }
    // Expand: 140ms lead-in while width opens, 300ms smooth reveal, 22ms stagger
    return {
      duration: 0.3,
      delay: 0.14 + Math.min(index, 12) * 0.022,
      ease: POWER2_OUT,
    };
  };

  // Sidebar width transition matching reference 420ms expand / 380ms (+80ms delay) collapse
  const sidebarWidthTransition = isReducedMotion
    ? { duration: 0, delay: 0 }
    : isCollapsed
    ? { duration: 0.38, delay: 0.08, ease: POWER3_IN_OUT }
    : { duration: 0.42, delay: 0, ease: POWER3_IN_OUT };

  // Toggle icon rotation transition (180deg expanded <-> 0deg collapsed)
  const toggleIconTransition = isReducedMotion
    ? { duration: 0, delay: 0 }
    : isCollapsed
    ? { duration: 0.36, delay: 0.08, ease: POWER3_IN_OUT }
    : { duration: 0.42, delay: 0, ease: POWER3_IN_OUT };

  return (
    <>
      {/* ====================================================================
          DESKTOP ANIMATED COLLAPSIBLE SIDEBAR (DPC-UXR-019 / DPC-UXR-019-A)
          Zero-shift icon geometry:
            Sidebar px = 12px
            - Brand 24px icon at pl-[8px]  -> x = 20px (20 + 24 + 20 = 64px)
            - Nav & Toggle 20px icons at pl-[10px] -> x = 22px (22 + 20 + 22 = 64px)
            - Profile 32px avatar at pl-[4px] -> x = 16px (16 + 32 + 16 = 64px)
          ==================================================================== */}
      <motion.aside
        id="app-sidebar"
        aria-label="Primary sidebar"
        data-collapsed={isCollapsed ? 'true' : 'false'}
        initial={false}
        animate={{ width: isCollapsed ? collapsedWidthPx : expandedWidthPx }}
        transition={sidebarWidthTransition}
        className="crm-sidebar hidden lg:flex h-full select-none"
      >
        {/* REGION A: Fixed Top Branding Header (never scrolls) */}
        <div className="crm-sidebar-header px-[12px] pt-[16px] pb-[12px]">
          <div className="flex items-center gap-[12px] pl-[8px] h-[36px] overflow-hidden">
            <div
              className="w-[24px] h-[24px] rounded-[6px] bg-[#00695C] text-white flex items-center justify-center shrink-0"
              aria-hidden="true"
            >
              <PhoneCall className="w-[14px] h-[14px] stroke-[2]" />
            </div>

            <motion.div
              initial={false}
              animate={{
                opacity: isCollapsed ? 0 : 1,
                x: isCollapsed ? -8 : 0,
              }}
              transition={getLabelTransition(0)}
              aria-hidden={isCollapsed || undefined}
              className="min-w-0 flex flex-col justify-center overflow-hidden whitespace-nowrap"
            >
              <div className="flex items-baseline gap-1.5 leading-none">
                <span className="font-heading font-semibold text-[15px] tracking-[-0.01em] text-[var(--dp-sidebar-text)]">
                  DialPulse
                </span>
                <span className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--dp-sidebar-active-text)]">
                  CRM
                </span>
              </div>
              <span className="text-[11px] leading-[1.2] text-[var(--dp-sidebar-text-muted)] mt-0.5 truncate">
                Client Operations
              </span>
            </motion.div>
          </div>
        </div>

        {/* REGION B: Scrollable Navigation Region (ZERO visible scrollbars) */}
        <nav
          id="sidebar-nav-list"
          aria-label="Workspace navigation"
          className="crm-sidebar-navigation px-[12px] py-[4px]"
        >
          <div className="flex flex-col" style={{ gap: 'var(--dp-nav-gap, 4px)' }}>
            {visibleGroups.map((group, groupIndex) => (
              <React.Fragment key={group.section}>
                {groupIndex > 0 && (
                  <div
                    role="separator"
                    aria-hidden="true"
                    className="h-px mx-[8px] my-[4px] bg-[var(--dp-sidebar-divider)] shrink-0"
                  />
                )}

                {group.items.map((item) => {
                  const Icon = item.icon;
                  const isActive = currentView === item.id;
                  const itemIndex = flatIndexMap.get(item.id) ?? 0;
                  const badgeText = item.badgeLabel ?? (item.badge !== undefined ? String(item.badge) : undefined);
                  const accessibleLabel = badgeText ? `${item.label} (${badgeText})` : item.label;

                  return (
                    <SidebarTooltip
                      key={item.id}
                      label={item.label}
                      secondary={badgeText}
                      enabled={isCollapsed}
                    >
                      {(tooltipProps) => (
                        <button
                          id={`sidebar-nav-${item.id}`}
                          type="button"
                          onClick={() => handleNavClick(item.id)}
                          onMouseEnter={tooltipProps.onMouseEnter}
                          onMouseLeave={tooltipProps.onMouseLeave}
                          onFocus={(e) => {
                            e.currentTarget.scrollIntoView({ block: 'nearest' });
                            tooltipProps.onFocus(e);
                          }}
                          onBlur={tooltipProps.onBlur}
                          aria-describedby={tooltipProps['aria-describedby']}
                          aria-current={isActive ? 'page' : undefined}
                          aria-label={isCollapsed ? accessibleLabel : undefined}
                          className={`group relative w-full h-[var(--dp-nav-row-height,36px)] pl-[10px] pr-[10px] rounded-[8px] flex items-center gap-[12px] text-left overflow-hidden transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dp-sidebar-active-text)] focus-visible:ring-inset ${
                            isActive
                              ? 'bg-[var(--dp-sidebar-active-bg)] text-[var(--dp-sidebar-active-text)] font-semibold'
                              : 'text-[var(--dp-sidebar-text)] hover:bg-[var(--dp-sidebar-hover)] font-normal'
                          }`}
                        >
                          <Icon
                            className={`w-[20px] h-[20px] shrink-0 stroke-[1.75] transition-colors duration-150 ${
                              isActive
                                ? 'text-[var(--dp-sidebar-active-text)]'
                                : 'text-[var(--dp-sidebar-text-muted)] group-hover:text-[var(--dp-sidebar-text)]'
                            }`}
                            aria-hidden={true}
                          />

                          {/* Subtle collapsed-only dot indicator for attention badges (no cluttering box) */}
                          {isCollapsed && badgeText && (
                            <span
                              aria-hidden="true"
                              className={`absolute top-[7px] right-[7px] w-[6px] h-[6px] rounded-full ${
                                item.badgeTone === 'amber'
                                  ? 'bg-amber-500 dark:bg-amber-400'
                                  : 'bg-[#00695C] dark:bg-[#7EE0CE]'
                              }`}
                            />
                          )}

                          <motion.span
                            initial={false}
                            animate={{
                              opacity: isCollapsed ? 0 : 1,
                              x: isCollapsed ? -8 : 0,
                            }}
                            transition={getLabelTransition(itemIndex + 1)}
                            aria-hidden={isCollapsed || undefined}
                            className="flex items-center justify-between flex-1 min-w-0 gap-2 whitespace-nowrap overflow-hidden"
                          >
                            <span className="text-[14px] leading-[1.3] truncate">
                              {item.label}
                            </span>
                            {badgeText && (
                              <span
                                className={`shrink-0 text-[11px] font-medium tabular-nums ${
                                  item.badgeTone === 'amber'
                                    ? 'text-[#B45309] dark:text-[#FCD34D]'
                                    : isActive
                                    ? 'text-[var(--dp-sidebar-active-text)]'
                                    : 'text-[var(--dp-sidebar-text-muted)]'
                                }`}
                              >
                                {badgeText}
                              </span>
                            )}
                          </motion.span>
                        </button>
                      )}
                    </SidebarTooltip>
                  );
                })}
              </React.Fragment>
            ))}
          </div>
        </nav>

        {/* REGION C: Fixed Bottom Controls — Authenticated User Profile + Expand/Collapse Toggle */}
        <div className="crm-sidebar-footer px-[12px] pt-[10px] pb-[14px] border-t border-[var(--dp-sidebar-divider)] flex flex-col gap-[4px]">
          {/* Authenticated User Profile Trigger (Desktop Account & Role Menu) */}
          <SidebarTooltip
            label={currentUser?.name || 'Account'}
            secondary={`${roleBadgeLabel} · ${workspaceLabel}`}
            enabled={isCollapsed}
          >
            {(tooltipProps) => (
              <button
                ref={profileButtonRef}
                id="btn-sidebar-user-menu"
                type="button"
                onClick={handleProfileClick}
                onMouseEnter={tooltipProps.onMouseEnter}
                onMouseLeave={tooltipProps.onMouseLeave}
                onFocus={tooltipProps.onFocus}
                onBlur={tooltipProps.onBlur}
                aria-describedby={tooltipProps['aria-describedby']}
                aria-haspopup="menu"
                aria-expanded={isAccountMenuOpen}
                className={`w-full h-[44px] pl-[4px] pr-[8px] rounded-[8px] flex items-center gap-[10px] text-left overflow-hidden transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dp-sidebar-active-text)] focus-visible:ring-inset ${
                  isAccountMenuOpen
                    ? 'bg-[var(--dp-sidebar-hover)]'
                    : 'hover:bg-[var(--dp-sidebar-hover)]'
                }`}
              >
                <span aria-hidden="true" className="shrink-0">
                  <AvatarBadge name={currentUser?.name || 'User'} size="md" />
                </span>

                <motion.div
                  initial={false}
                  animate={{
                    opacity: isCollapsed ? 0 : 1,
                    x: isCollapsed ? -8 : 0,
                  }}
                  transition={getLabelTransition(totalNavCount + 1)}
                  aria-hidden={isCollapsed || undefined}
                  className="min-w-0 flex-1 overflow-hidden whitespace-nowrap"
                >
                  <div className="text-[13px] font-medium leading-[1.25] text-[var(--dp-sidebar-text)] truncate">
                    {currentUser?.name || 'Account'}
                  </div>
                  <div className="text-[11px] leading-[1.25] text-[var(--dp-sidebar-text-muted)] truncate">
                    {roleBadgeLabel}
                  </div>
                </motion.div>
                <span className="sr-only">User account and role menu</span>
              </button>
            )}
          </SidebarTooltip>

          {/* Bottom Expand / Collapse Toggle Control */}
          <SidebarTooltip label="Expand sidebar" enabled={isCollapsed}>
            {(tooltipProps) => (
              <button
                id="btn-toggle-sidebar-compact"
                type="button"
                onClick={() => setIsCollapsed((prev) => !prev)}
                onMouseEnter={tooltipProps.onMouseEnter}
                onMouseLeave={tooltipProps.onMouseLeave}
                onFocus={tooltipProps.onFocus}
                onBlur={tooltipProps.onBlur}
                aria-describedby={tooltipProps['aria-describedby']}
                aria-expanded={!isCollapsed}
                aria-controls="sidebar-nav-list"
                aria-label={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
                className="w-full h-[40px] pl-[10px] pr-[10px] rounded-[8px] flex items-center gap-[12px] text-left overflow-hidden text-[var(--dp-sidebar-text-muted)] hover:text-[var(--dp-sidebar-text)] hover:bg-[var(--dp-sidebar-hover)] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dp-sidebar-active-text)] focus-visible:ring-inset"
              >
                <motion.span
                  initial={false}
                  animate={{ rotate: isCollapsed ? 0 : 180 }}
                  transition={toggleIconTransition}
                  className="w-[20px] h-[20px] flex items-center justify-center shrink-0"
                  aria-hidden="true"
                >
                  <ChevronRight className="w-[18px] h-[18px] stroke-[1.75]" />
                </motion.span>

                <motion.span
                  initial={false}
                  animate={{
                    opacity: isCollapsed ? 0 : 1,
                    x: isCollapsed ? -8 : 0,
                  }}
                  transition={getLabelTransition(totalNavCount + 2)}
                  aria-hidden={isCollapsed || undefined}
                  className="text-[13px] font-medium whitespace-nowrap truncate"
                >
                  Collapse
                </motion.span>
              </button>
            )}
          </SidebarTooltip>
        </div>
      </motion.aside>

      {/* Portal Account Menu for Desktop Sidebar Profile (never clipped by sidebar overflow:hidden) */}
      <AccountMenuPanel
        isOpen={isAccountMenuOpen}
        onClose={() => setIsAccountMenuOpen(false)}
        onOpenSecurityModal={() => setIsSecurityModalOpen(true)}
        onOpenSupport={() => handleNavClick('support')}
        anchorRect={accountAnchorRect}
        triggerRef={profileButtonRef}
      />

      <AccountSecurityModal
        isOpen={isSecurityModalOpen}
        onClose={() => setIsSecurityModalOpen(false)}
      />

      {/* ====================================================================
          MOBILE & TABLET NAVIGATION DRAWER (< lg)
          Scrollbar-free touch scrolling (.crm-mobile-navigation-scroll)
          ==================================================================== */}
      {isOpenMobile && (
        <div className="fixed inset-0 z-[90] lg:hidden flex">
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
            className="relative z-10 w-[264px] max-w-[85vw] h-full bg-[var(--dp-sidebar-bg)] text-[var(--dp-sidebar-text)] border-r border-[var(--dp-sidebar-border)] flex flex-col min-h-0 overflow-hidden shadow-xl"
          >
            {/* Mobile Drawer Fixed Top Brand Header */}
            <div className="crm-sidebar-header h-[56px] px-[16px] border-b border-[var(--dp-sidebar-divider)] flex items-center justify-between">
              <div className="flex items-center gap-[10px] min-w-0">
                <div
                  className="w-[26px] h-[26px] rounded-[6px] bg-[#00695C] text-white flex items-center justify-center shrink-0"
                  aria-hidden="true"
                >
                  <PhoneCall className="w-[14px] h-[14px] stroke-[2]" />
                </div>
                <div className="min-w-0 leading-tight">
                  <div className="flex items-baseline gap-1.5">
                    <span className="font-heading font-semibold text-[15px] text-[var(--dp-sidebar-text)]">
                      DialPulse
                    </span>
                    <span className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[var(--dp-sidebar-active-text)]">
                      CRM
                    </span>
                  </div>
                  <p className="text-[11px] text-[var(--dp-sidebar-text-muted)] truncate">
                    {workspaceLabel}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onCloseMobile}
                aria-label="Close navigation drawer"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-[8px] text-[var(--dp-sidebar-text-muted)] hover:text-[var(--dp-sidebar-text)] hover:bg-[var(--dp-sidebar-hover)] transition-colors"
              >
                <X className="w-5 h-5" aria-hidden="true" />
              </button>
            </div>

            {/* Mobile Drawer Scrollbar-Free Navigation */}
            <nav
              aria-label="Workspace navigation"
              className="crm-mobile-navigation-scroll px-[12px] py-[10px]"
            >
              <div className="flex flex-col gap-[4px]">
                {visibleGroups.map((group, groupIndex) => (
                  <React.Fragment key={group.section}>
                    {groupIndex > 0 && (
                      <div
                        role="separator"
                        aria-hidden="true"
                        className="h-px mx-[8px] my-[6px] bg-[var(--dp-sidebar-divider)]"
                      />
                    )}
                    {group.items.map((item) => {
                      const Icon = item.icon;
                      const isActive = currentView === item.id;
                      const badgeText =
                        item.badgeLabel ?? (item.badge !== undefined ? String(item.badge) : undefined);

                      return (
                        <button
                          key={item.id}
                          id={`mobile-nav-${item.id}`}
                          type="button"
                          onClick={() => handleNavClick(item.id)}
                          aria-current={isActive ? 'page' : undefined}
                          className={`w-full min-h-[44px] px-[12px] rounded-[8px] flex items-center gap-[12px] text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--dp-sidebar-active-text)] ${
                            isActive
                              ? 'bg-[var(--dp-sidebar-active-bg)] text-[var(--dp-sidebar-active-text)] font-semibold'
                              : 'text-[var(--dp-sidebar-text)] hover:bg-[var(--dp-sidebar-hover)] font-normal'
                          }`}
                        >
                          <Icon
                            className={`w-[20px] h-[20px] shrink-0 stroke-[1.75] ${
                              isActive
                                ? 'text-[var(--dp-sidebar-active-text)]'
                                : 'text-[var(--dp-sidebar-text-muted)]'
                            }`}
                            aria-hidden={true}
                          />
                          <span className="text-[14px] flex-1 truncate">{item.label}</span>
                          {badgeText && (
                            <span
                              className={`shrink-0 text-[11px] font-medium tabular-nums ${
                                item.badgeTone === 'amber'
                                  ? 'text-[#B45309] dark:text-[#FCD34D]'
                                  : 'text-[var(--dp-sidebar-text-muted)]'
                              }`}
                            >
                              {badgeText}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </React.Fragment>
                ))}
              </div>
            </nav>

            {/* Mobile Drawer Fixed Bottom Authenticated User Summary */}
            <div className="crm-sidebar-footer px-[14px] py-[12px] border-t border-[var(--dp-sidebar-divider)] flex items-center gap-[10px]">
              <AvatarBadge name={currentUser?.name || 'User'} size="md" />
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-medium text-[var(--dp-sidebar-text)] truncate">
                  {currentUser?.name || 'Account'}
                </div>
                <div className="text-[11px] text-[var(--dp-sidebar-text-muted)] truncate">
                  {roleBadgeLabel} · {workspaceLabel}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
