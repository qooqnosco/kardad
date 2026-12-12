import { useState, type CSSProperties, type FC } from 'react';
import {
  Briefcase,
  ChevronDown,
  ChevronsDown,
  ChevronsUp,
  ExternalLink,
  X,
  type LucideIcon,
} from 'lucide-react';

export interface SidebarSubItem {
  key: string;
  label: string;
  icon: LucideIcon;
  accentHex: string;
  badgeCount?: number;
}

export interface SidebarGroup {
  key: string;
  label: string;
  icon: LucideIcon;
  accentHex: string;
  accentToHex: string;
  /** اگر گروه خودش صفحه مستقیم دارد (مثل داشبورد) */
  directMenuKey?: string;
  badgeCount?: number;
  children: SidebarSubItem[];
}

export interface ModernRtlSidebarProps {
  brandTitle: string;
  brandSubtitle?: string;
  brandIcon?: LucideIcon;
  groups: SidebarGroup[];
  activeKey: string;
  onSelect: (menuKey: string) => void;
  /** باز/بسته بودن کشوی منو در موبایل */
  mobileOpen: boolean;
  onMobileClose: () => void;
  isDark?: boolean;
  primaryColor?: string;
  primaryHoverColor?: string;
  /** دکمه ثابت پایین ناوبری (اختیاری) */
  footerAction?: {
    label: string;
    onClick: () => void;
    icon?: LucideIcon;
  };
}

const toPersianDigits = (val: string | number) =>
  String(val).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);

export const ModernRtlSidebar: FC<ModernRtlSidebarProps> = ({
  brandTitle,
  brandSubtitle = 'پنل مدیریت',
  brandIcon: BrandIcon = Briefcase,
  groups,
  activeKey,
  onSelect,
  mobileOpen,
  onMobileClose,
  isDark = false,
  primaryColor = '#2563EB',
  primaryHoverColor = '#1D4ED8',
  footerAction,
}) => {
  // پیش‌فرض همه گروه‌ها بسته باشند
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(groups.map((g) => [g.key, false]))
  );

  const sidebarBg = isDark ? '#0F172A' : '#FFFFFF';
  const sidebarText = isDark ? '#F8FAFC' : '#0F172A';
  const sidebarMuted = isDark ? '#94A3B8' : '#64748B';
  const sidebarBorder = isDark ? '#1E293B' : '#E2E8F0';

  const allExpanded = groups.length > 0 && groups.every((g) => Boolean(expandedGroups[g.key]));

  const toggleGroup = (groupKey: string) => {
    setExpandedGroups((prev) => ({ ...prev, [groupKey]: !prev[groupKey] }));
  };

  const toggleAllGroups = () => {
    const nextState = !allExpanded;
    setExpandedGroups(Object.fromEntries(groups.map((g) => [g.key, nextState])));
  };

  const FooterIcon = footerAction?.icon || ExternalLink;

  return (
    <>
      {/* پس‌زمینه تیره در موبایل */}
      {mobileOpen && (
        <div
          onClick={onMobileClose}
          className="fixed inset-0 z-20 bg-slate-900/45 lg:hidden"
          aria-hidden="true"
        />
      )}

      <aside
        dir="rtl"
        id="app-navigation-sidebar"
        aria-label="ناوبری اصلی کارداد"
        style={{
          backgroundColor: sidebarBg,
          color: sidebarText,
          borderColor: sidebarBorder,
        }}
        className={`fixed inset-y-0 right-0 z-30 h-dvh w-[276px] flex flex-col justify-between border-l transition-transform duration-200 lg:sticky lg:top-0 lg:h-screen lg:self-start lg:translate-x-0 shrink-0 ${
          mobileOpen ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        <div className="flex flex-col min-h-0 flex-1">
          {/* هدر برند + دکمه کوچک باز/بسته شدن همه */}
          <div
            style={{ borderColor: sidebarBorder }}
            className="flex items-center justify-between gap-2 px-4 py-3.5 border-b shrink-0"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
                style={{
                  background: `linear-gradient(135deg, ${primaryColor} 0%, ${primaryHoverColor} 100%)`,
                  color: '#FFFFFF',
                  boxShadow: `0 6px 14px -4px ${primaryColor}70`,
                }}
              >
                <BrandIcon className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <span
                  style={{ color: sidebarText }}
                  className="text-sm font-extrabold tracking-tight block truncate"
                  title={brandTitle}
                >
                  {brandTitle}
                </span>
                {brandSubtitle && (
                  <span
                    style={{ color: sidebarMuted }}
                    className="text-[11px] font-medium block truncate mt-0.5"
                  >
                    {brandSubtitle}
                  </span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={toggleAllGroups}
                title={allExpanded ? 'بسته شدن همه' : 'باز شدن همه'}
                aria-label={allExpanded ? 'بسته شدن همه گروه‌های منو' : 'باز شدن همه گروه‌های منو'}
                aria-pressed={allExpanded}
                style={{
                  color: sidebarMuted,
                  borderColor: sidebarBorder,
                  backgroundColor: isDark ? '#1E293B' : '#F8FAFC',
                }}
                className="w-7 h-7 rounded-lg border flex items-center justify-center hover:opacity-85 transition-opacity"
              >
                {allExpanded ? (
                  <ChevronsUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronsDown className="w-3.5 h-3.5" />
                )}
              </button>

              <button
                type="button"
                onClick={onMobileClose}
                title="بستن منو"
                aria-label="بستن منوی ناوبری"
                style={{
                  color: sidebarMuted,
                  borderColor: sidebarBorder,
                  backgroundColor: isDark ? '#1E293B' : '#F8FAFC',
                }}
                className="w-7 h-7 rounded-lg border flex items-center justify-center lg:hidden hover:opacity-85 transition-opacity"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* فهرست گروه‌ها و زیرمنوها */}
          <nav
            aria-label="منوی اصلی"
            className="flex-1 overflow-y-auto px-3 py-3 space-y-2"
          >
            {groups.map((group) => {
              const GroupIcon = group.icon;
              const hasChildren = group.children.length > 0;
              const isExpanded = Boolean(expandedGroups[group.key]);
              const isDirectActive = Boolean(group.directMenuKey && activeKey === group.directMenuKey);
              const hasActiveChild = group.children.some((child) => child.key === activeKey);
              const isGroupActive = isDirectActive || hasActiveChild;

              const handleGroupClick = () => {
                if (group.directMenuKey && !hasChildren) {
                  onSelect(group.directMenuKey);
                  onMobileClose();
                  return;
                }
                if (group.directMenuKey && hasChildren) {
                  onSelect(group.directMenuKey);
                }
                toggleGroup(group.key);
              };

              return (
                <div key={group.key} className="select-none">
                  <button
                    type="button"
                    onClick={handleGroupClick}
                    aria-expanded={hasChildren ? isExpanded : undefined}
                    aria-current={isDirectActive ? 'page' : undefined}
                    style={{
                      background: `linear-gradient(135deg, ${group.accentHex} 0%, ${group.accentToHex} 100%)`,
                      boxShadow: isGroupActive
                        ? `0 8px 18px -6px ${group.accentHex}90, 0 0 0 2px ${group.accentHex}35`
                        : `0 4px 12px -6px ${group.accentHex}66`,
                    }}
                    className="sidebar-group-header w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-white text-right"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-7 h-7 rounded-lg bg-white/20 flex items-center justify-center shrink-0">
                        <GroupIcon className="w-4 h-4 text-white" />
                      </span>
                      <span className="text-[13px] font-bold truncate">{group.label}</span>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {typeof group.badgeCount === 'number' && group.badgeCount > 0 && (
                        <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-white/25 text-white text-[11px] font-bold flex items-center justify-center tabular-nums">
                          {toPersianDigits(group.badgeCount)}
                        </span>
                      )}
                      {hasChildren && (
                        <ChevronDown
                          className={`w-4 h-4 text-white/90 transition-transform duration-200 ${
                            isExpanded ? 'rotate-180' : ''
                          }`}
                        />
                      )}
                    </div>
                  </button>

                  {hasChildren && (
                    <div
                      className={`grid transition-[grid-template-rows,opacity] duration-200 ease-out ${
                        isExpanded ? 'grid-rows-[1fr] opacity-100 mt-1.5' : 'grid-rows-[0fr] opacity-0'
                      }`}
                    >
                      <div className="overflow-hidden">
                        <div
                          style={{ borderColor: sidebarBorder }}
                          className="pr-2.5 mr-3.5 border-r space-y-1 py-0.5"
                        >
                          {group.children.map((item) => {
                            const SubIcon = item.icon;
                            const isActive = activeKey === item.key;

                            return (
                              <button
                                key={item.key}
                                type="button"
                                data-active={isActive ? 'true' : 'false'}
                                aria-current={isActive ? 'page' : undefined}
                                onClick={() => {
                                  onSelect(item.key);
                                  onMobileClose();
                                }}
                                style={
                                  {
                                    '--menu-hover-bg': isDark
                                      ? `linear-gradient(135deg, ${group.accentHex}34 0%, ${group.accentToHex}1F 100%)`
                                      : `linear-gradient(135deg, ${group.accentHex}24 0%, ${group.accentToHex}12 100%)`,
                                    '--menu-hover-color': isDark ? '#F8FAFC' : group.accentToHex,
                                    '--menu-hover-shadow': isDark
                                      ? `inset 0 1px 0 rgba(255, 255, 255, 0.16), inset 0 0 0 1px ${group.accentHex}4D, 0 8px 18px -10px ${group.accentHex}80`
                                      : `inset 0 1px 0 rgba(255, 255, 255, 0.78), inset 0 0 0 1px ${group.accentHex}3D, 0 8px 18px -10px ${group.accentHex}66`,
                                    background: isActive
                                      ? isDark
                                        ? `linear-gradient(135deg, ${group.accentHex}36 0%, ${group.accentToHex}22 100%)`
                                        : `linear-gradient(135deg, ${group.accentHex}22 0%, ${group.accentToHex}12 100%)`
                                      : undefined,
                                    color: isActive
                                      ? isDark
                                        ? '#F8FAFC'
                                        : group.accentToHex
                                      : sidebarText,
                                    boxShadow: isActive
                                      ? isDark
                                        ? `inset 0 1px 0 rgba(255, 255, 255, 0.14), inset 0 0 0 1px ${group.accentHex}55`
                                        : `inset 0 1px 0 rgba(255, 255, 255, 0.75), inset 0 0 0 1px ${group.accentHex}45`
                                      : 'none',
                                  } as CSSProperties
                                }
                                className="sidebar-sub-item w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-right"
                              >
                                <div className="flex items-center gap-2 min-w-0">
                                  <span
                                    style={{
                                      backgroundColor: isActive
                                        ? group.accentHex
                                        : isDark
                                          ? `${group.accentHex}26`
                                          : `${group.accentHex}18`,
                                      color: isActive ? '#FFFFFF' : group.accentHex,
                                    }}
                                    className="w-6 h-6 rounded-md flex items-center justify-center shrink-0 transition-colors"
                                  >
                                    <SubIcon className="w-3.5 h-3.5" />
                                  </span>
                                  <span
                                    className={`text-[12.5px] truncate ${
                                      isActive ? 'font-bold' : 'font-medium'
                                    }`}
                                  >
                                    {item.label}
                                  </span>
                                </div>

                                {typeof item.badgeCount === 'number' && item.badgeCount > 0 && (
                                  <span
                                    style={{
                                      backgroundColor: isActive
                                        ? group.accentHex
                                        : isDark
                                          ? `${group.accentHex}26`
                                          : `${group.accentHex}18`,
                                      color: isActive ? '#FFFFFF' : group.accentHex,
                                    }}
                                    className="min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-bold flex items-center justify-center shrink-0 tabular-nums"
                                  >
                                    {toPersianDigits(item.badgeCount)}
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </nav>
        </div>

        {/* دکمه ثابت پایین ناوبری (اختیاری) */}
        {footerAction && (
          <div
            style={{ borderColor: sidebarBorder }}
            className="px-3 py-3 border-t shrink-0"
          >
            <button
              type="button"
              onClick={() => {
                footerAction.onClick();
                onMobileClose();
              }}
              style={{
                borderColor: sidebarBorder,
                backgroundColor: isDark ? '#1E293B' : '#F8FAFC',
                color: sidebarText,
              }}
              className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border text-xs font-bold hover:opacity-90 transition-opacity"
            >
              <FooterIcon className="w-4 h-4 shrink-0" style={{ color: primaryColor }} />
              <span className="truncate">{footerAction.label}</span>
            </button>
          </div>
        )}
      </aside>
    </>
  );
};

export default ModernRtlSidebar;
