import {
  LayoutDashboard,
  Search,
  Users,
  Sparkles,
  Globe,
  FileSpreadsheet,
  History,
  KeyRound,
  Settings,
  PanelLeftClose,
  PanelLeftOpen,
  X,
  LogOut,
  ShieldCheck,
  ClipboardList,
} from 'lucide-react';
import type { EffectiveRole, NavSection, UserProfile } from '../types/app.ts';

interface SidebarProps {
  activeSection: NavSection;
  onSelect: (section: NavSection) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  user: UserProfile;
  onSignOut: () => void;
}

const ROLE_LABELS: Record<EffectiveRole, string> = {
  master_admin: 'Master Admin',
  administrator: 'Administrator',
  user: 'User',
};

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  icon: typeof LayoutDashboard;
  allowedRoles?: EffectiveRole[];
}> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'finder', label: 'Lead Finder', icon: Search },
  { id: 'leads', label: 'Saved Leads', icon: Users },
  { id: 'enrichment', label: 'Data Enrichment', icon: Sparkles },
  { id: 'analysis', label: 'Website Analysis', icon: Globe },
  { id: 'spreadsheets', label: 'Spreadsheet Manager', icon: FileSpreadsheet },
  { id: 'history', label: 'Search History', icon: History },
  {
    id: 'apis',
    label: 'API Management',
    icon: KeyRound,
    allowedRoles: ['master_admin'],
  },
  {
    id: 'users',
    label: 'User Management',
    icon: ShieldCheck,
    allowedRoles: ['master_admin', 'administrator'],
  },
  {
    id: 'activity',
    label: 'Activity Logs',
    icon: ClipboardList,
    allowedRoles: ['master_admin', 'administrator'],
  },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export function Sidebar({
  activeSection,
  onSelect,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
  user,
  onSignOut,
}: SidebarProps) {
  const effectiveRole: EffectiveRole = user.effectiveRole ?? 'user';
  const visibleItems = NAV_ITEMS.filter(
    (item) => !item.allowedRoles || item.allowedRoles.includes(effectiveRole),
  );

  const handleSelect = (id: NavSection) => {
    onSelect(id);
    onCloseMobile();
  };

  const renderContent = (isMobile: boolean) => (
    <div className="flex flex-col h-full bg-white dark:bg-[#111114] border-r border-zinc-200 dark:border-zinc-800/90">
      <div className="flex items-center justify-between h-14 px-4 border-b border-zinc-200 dark:border-zinc-800/90 shrink-0">
        {(!collapsed || isMobile) && (
          <span className="font-display text-base font-bold tracking-tight text-zinc-900 dark:text-zinc-50 whitespace-nowrap shrink-0">
            Fieldmark
          </span>
        )}
        {isMobile ? (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
            className="p-1.5 rounded-md text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        ) : (
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className={`p-1.5 rounded-md text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer ${
              collapsed ? 'mx-auto' : ''
            }`}
          >
            {collapsed ? (
              <PanelLeftOpen className="w-4 h-4" />
            ) : (
              <PanelLeftClose className="w-4 h-4" />
            )}
          </button>
        )}
      </div>

      <nav className="flex-1 overflow-y-auto px-2.5 py-3 space-y-0.5" aria-label="Primary">
        {visibleItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelect(item.id)}
              title={collapsed && !isMobile ? item.label : undefined}
              className={`w-full flex items-center gap-3 px-2.5 py-2 rounded-lg text-[13px] font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                isActive
                  ? 'bg-[#0F766E]/10 text-[#0F766E] dark:bg-[#14B8A6]/12 dark:text-[#2DD4BF]'
                  : 'text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800/70 hover:text-zinc-900 dark:hover:text-zinc-100'
              } ${collapsed && !isMobile ? 'justify-center px-0' : ''}`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              {(!collapsed || isMobile) && (
                <span className="truncate">{item.label}</span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="border-t border-zinc-200 dark:border-zinc-800/90 p-3 shrink-0">
        {!collapsed || isMobile ? (
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                {user.displayName || user.username || user.email.split('@')[0]}
              </div>
              <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                {ROLE_LABELS[effectiveRole]}
                {user.username ? ` · @${user.username}` : ''}
              </div>
            </div>
            <button
              type="button"
              onClick={onSignOut}
              title="Sign out"
              aria-label="Sign out"
              className="p-1.5 rounded-md text-zinc-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer shrink-0"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={onSignOut}
            title="Sign out"
            aria-label="Sign out"
            className="w-full flex justify-center p-1.5 rounded-md text-zinc-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );

  return (
    <>
      <aside
        className={`hidden lg:block shrink-0 transition-all duration-150 ${
          collapsed ? 'w-[68px]' : 'w-[248px]'
        }`}
      >
        <div className="sticky top-0 h-screen">{renderContent(false)}</div>
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <button
            type="button"
            aria-label="Close overlay"
            className="fixed inset-0 bg-black/60 backdrop-blur-[1px]"
            onClick={onCloseMobile}
          />
          <div className="relative w-[272px] max-w-[85vw] h-full z-10">
            {renderContent(true)}
          </div>
        </div>
      )}
    </>
  );
}
