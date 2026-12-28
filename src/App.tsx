import { useEffect, useState } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import { Menu, Sun, Moon } from 'lucide-react';
import { auth, authFetch, logOut, setLocalSessionToken } from './lib/firebase.ts';
import type {
  DashboardData,
  NavSection,
  SearchFiltersState,
  UserProfile,
} from './types/app.ts';
import { AuthGate } from './components/AuthGate.tsx';
import { Sidebar } from './components/Sidebar.tsx';
import { DashboardView } from './components/DashboardView.tsx';
import { AddBusinessModal } from './components/AddBusinessModal.tsx';
import { LeadFinderView } from './components/LeadFinderView.tsx';
import { SavedLeadsView } from './components/SavedLeadsView.tsx';
import { SpreadsheetManagerView } from './components/SpreadsheetManagerView.tsx';
import { DataEnrichmentView } from './components/DataEnrichmentView.tsx';
import { WebsiteAnalysisView } from './components/WebsiteAnalysisView.tsx';
import { UserManagementView } from './components/UserManagementView.tsx';
import { ActivityLogsView } from './components/ActivityLogsView.tsx';
import {
  ApiManagementView,
  SearchHistoryView,
  SettingsView,
} from './components/WorkspaceViews.tsx';

const SECTION_TITLES: Record<NavSection, string> = {
  dashboard: 'Dashboard',
  finder: 'Lead Finder',
  leads: 'Saved Leads',
  enrichment: 'Data Enrichment',
  analysis: 'Website Analysis',
  spreadsheets: 'Spreadsheet Manager',
  history: 'Search History',
  apis: 'API Management',
  users: 'User Management',
  activity: 'Activity Logs',
  settings: 'Settings',
};

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [localSessionActive, setLocalSessionActive] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);

  const [theme, setTheme] = useState<'dark' | 'light'>('dark');
  const [activeSection, setActiveSection] = useState<NavSection>('dashboard');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [addModalOpen, setAddModalOpen] = useState(false);

  const [dashboard, setDashboard] = useState<DashboardData | null>(null);
  const [dashboardLoading, setDashboardLoading] = useState(false);
  const [dashboardError, setDashboardError] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);
  const [pendingSearchFilters, setPendingSearchFilters] =
    useState<Partial<SearchFiltersState> | null>(null);

  // Sync Tailwind v4 class-based dark mode on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [theme]);

  const isAuthenticated = Boolean(firebaseUser || localSessionActive);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setFirebaseUser(nextUser);
      setAuthReady(true);
      if (!nextUser && !localSessionActive) {
        setProfile(null);
        setDashboard(null);
      }
    });
    return unsubscribe;
  }, [localSessionActive]);

  useEffect(() => {
    if (!authReady || !firebaseUser || localSessionActive) return;
    let cancelled = false;
    setProfileError(null);
    authFetch('/api/me')
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Could not load profile.');
        if (!cancelled && data.user) {
          setProfile(data.user);
          if (
            data.user.themePreference === 'light' ||
            data.user.themePreference === 'dark'
          ) {
            setTheme(data.user.themePreference);
          }
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setProfileError(
            err instanceof Error ? err.message : 'Unable to connect to workspace.',
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [authReady, firebaseUser, localSessionActive]);

  const loadDashboard = async () => {
    if (!isAuthenticated) return;
    setDashboardLoading(true);
    setDashboardError(null);
    try {
      const res = await authFetch('/api/dashboard');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not load dashboard.');
      setDashboard(data);
    } catch (err) {
      setDashboardError(
        err instanceof Error ? err.message : 'Failed to load dashboard.',
      );
    } finally {
      setDashboardLoading(false);
    }
  };

  useEffect(() => {
    if (!authReady || !isAuthenticated || !profile) return;
    void loadDashboard();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, isAuthenticated, profile?.id, refreshTick]);

  // Guard restricted sections whenever role changes
  useEffect(() => {
    if (!profile) return;
    const role = profile.effectiveRole ?? 'user';
    if (activeSection === 'apis' && role !== 'master_admin') {
      setActiveSection('dashboard');
    }
    if (
      (activeSection === 'users' || activeSection === 'activity') &&
      role === 'user'
    ) {
      setActiveSection('dashboard');
    }
  }, [activeSection, profile]);

  const handleSetTheme = (next: 'dark' | 'light') => {
    setTheme(next);
    if (isAuthenticated) {
      void authFetch('/api/me/settings', {
        method: 'PATCH',
        body: JSON.stringify({ themePreference: next }),
      }).catch(() => {});
    }
  };

  const handleToggleTheme = () => {
    handleSetTheme(theme === 'dark' ? 'light' : 'dark');
  };

  const handleLocalAuth = (token: string, user: UserProfile) => {
    setLocalSessionToken(token);
    setLocalSessionActive(true);
    setProfile(user);
    setProfileError(null);
    if (user.themePreference === 'light' || user.themePreference === 'dark') {
      setTheme(user.themePreference);
    }
    setActiveSection('dashboard');
  };

  const handleSignOut = async () => {
    setLocalSessionToken(null);
    setLocalSessionActive(false);
    await logOut();
    setProfile(null);
    setDashboard(null);
    setActiveSection('dashboard');
  };

  const handleDataChanged = () => {
    setRefreshTick((t) => t + 1);
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#FAFAFA] dark:bg-[#09090B] flex items-center justify-center text-sm text-zinc-500">
        Loading workspace...
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <AuthGate
        theme={theme}
        onToggleTheme={handleToggleTheme}
        onLocalAuth={handleLocalAuth}
      />
    );
  }

  if (!profile) {
    return (
      <div className="min-h-screen bg-[#FAFAFA] dark:bg-[#09090B] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white dark:bg-[#111114] border border-zinc-200 dark:border-zinc-800 rounded-xl p-6 space-y-4 text-center">
          {profileError ? (
            <>
              <p className="text-sm text-red-700 dark:text-red-400">{profileError}</p>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-zinc-300 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 cursor-pointer"
              >
                Sign out
              </button>
            </>
          ) : (
            <p className="text-sm text-zinc-500">Preparing your workspace...</p>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex bg-[#FAFAFA] text-[#111827] dark:bg-[#09090B] dark:text-[#FAFAFA]">
      <Sidebar
        activeSection={activeSection}
        onSelect={setActiveSection}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
        user={profile}
        onSignOut={() => void handleSignOut()}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 h-14 px-4 lg:px-6 flex items-center justify-between gap-4 bg-white/95 dark:bg-[#09090B]/95 backdrop-blur-sm border-b border-zinc-200 dark:border-zinc-800/90">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-1.5 rounded-md text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0 truncate">
              <span className="text-zinc-500 dark:text-zinc-400 hidden sm:inline whitespace-nowrap">
                Fieldmark
              </span>
              <span className="text-zinc-400 dark:text-zinc-600 hidden sm:inline">/</span>
              <span className="font-medium text-zinc-900 dark:text-zinc-100 truncate">
                {SECTION_TITLES[activeSection]}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleToggleTheme}
              aria-label="Toggle color theme"
              className="p-2 rounded-lg text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer shrink-0"
            >
              {theme === 'dark' ? (
                <Sun className="w-4 h-4" />
              ) : (
                <Moon className="w-4 h-4" />
              )}
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {activeSection === 'dashboard' && (
            <DashboardView
              data={dashboard}
              loading={dashboardLoading}
              error={dashboardError}
              theme={theme}
              onOpenAdd={() => setAddModalOpen(true)}
              onNavigate={setActiveSection}
            />
          )}
          {activeSection === 'finder' && (
            <LeadFinderView
              refreshTick={refreshTick}
              initialFilters={pendingSearchFilters}
              onConsumeInitialFilters={() => setPendingSearchFilters(null)}
              onChanged={handleDataChanged}
            />
          )}
          {activeSection === 'leads' && (
            <SavedLeadsView
              refreshTick={refreshTick}
              onOpenAdd={() => setAddModalOpen(true)}
              onChanged={handleDataChanged}
            />
          )}
          {activeSection === 'enrichment' && (
            <DataEnrichmentView
              refreshTick={refreshTick}
              onNavigateApis={() => setActiveSection('apis')}
              onChanged={handleDataChanged}
            />
          )}
          {activeSection === 'analysis' && (
            <WebsiteAnalysisView
              refreshTick={refreshTick}
              onChanged={handleDataChanged}
            />
          )}
          {activeSection === 'spreadsheets' && (
            <SpreadsheetManagerView onChanged={handleDataChanged} />
          )}
          {activeSection === 'history' && (
            <SearchHistoryView
              refreshTick={refreshTick}
              onRerunSearch={(filters) => {
                setPendingSearchFilters(filters);
                setActiveSection('finder');
              }}
            />
          )}
          {activeSection === 'apis' && profile.effectiveRole === 'master_admin' && (
            <ApiManagementView onChanged={handleDataChanged} />
          )}
          {activeSection === 'users' &&
            (profile.effectiveRole === 'master_admin' ||
              profile.effectiveRole === 'administrator') && (
              <UserManagementView currentUser={profile} />
            )}
          {activeSection === 'activity' &&
            (profile.effectiveRole === 'master_admin' ||
              profile.effectiveRole === 'administrator') && (
              <ActivityLogsView />
            )}
          {activeSection === 'settings' && (
            <SettingsView
              user={profile}
              theme={theme}
              onSetTheme={handleSetTheme}
              onUserUpdated={setProfile}
              onSignOut={() => void handleSignOut()}
            />
          )}
        </main>
      </div>

      <AddBusinessModal
        open={addModalOpen}
        onClose={() => setAddModalOpen(false)}
        onCreated={handleDataChanged}
      />
    </div>
  );
}
