import React, { useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import {
  LayoutDashboard,
  FolderKanban,
  Layers,
  Database,
  PenSquare,
  ClipboardList,
  Users,
  TrendingUp,
  PieChart,
  FileText,
  Bell,
  Settings,
  Sun,
  Moon,
  LogOut,
  Menu,
  X,
  Sparkles,
  Radio,
  ShieldCheck,
  Table2,
  GitBranch,
} from 'lucide-react';
import { auth, authFetch, getAuthToken, logOut, signInWithGoogle } from './lib/firebase.ts';
import { PublicFormView, PublicReportView } from './components/PublicFormView.tsx';
import { OverviewView } from './components/OverviewView.tsx';
import { ProjectsView, WorkspacesView } from './components/ProjectsWorkspacesView.tsx';
import { DatasetsView } from './components/DatasetsView.tsx';
import { DataEntryView, FormsView } from './components/DataEntryAndFormsView.tsx';
import { CollaboratorsView } from './components/CollaboratorsView.tsx';
import { AnalyticsView, DashboardsView } from './components/AnalyticsAndDashboardsView.tsx';
import {
  NotificationsView,
  ReportsView,
  SettingsView,
} from './components/ReportsNotificationsSettingsView.tsx';
import { AiAssistantDrawer } from './components/AiAssistantDrawer.tsx';

type NavTab =
  | 'overview'
  | 'projects'
  | 'workspaces'
  | 'datasets'
  | 'data-entry'
  | 'forms'
  | 'collaborators'
  | 'analytics'
  | 'dashboards'
  | 'reports'
  | 'notifications'
  | 'settings';

const NAV_ITEMS: { id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }[] =
  [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'projects', label: 'My Projects', icon: FolderKanban },
    { id: 'workspaces', label: 'Workspaces', icon: Layers },
    { id: 'datasets', label: 'Datasets', icon: Database },
    { id: 'data-entry', label: 'Data Entry', icon: PenSquare },
    { id: 'forms', label: 'Forms', icon: ClipboardList },
    { id: 'collaborators', label: 'Collaborators', icon: Users },
    { id: 'analytics', label: 'Analytics', icon: TrendingUp },
    { id: 'dashboards', label: 'Dashboards', icon: PieChart },
    { id: 'reports', label: 'Reports', icon: FileText },
    { id: 'notifications', label: 'Notifications', icon: Bell },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

export default function App() {
  const params = new URLSearchParams(window.location.search);
  const publicFormSlug = params.get('form');
  const publicReportToken = params.get('report');
  const inviteToken = params.get('invite');

  if (publicFormSlug) {
    return <PublicFormView slug={publicFormSlug} />;
  }
  if (publicReportToken) {
    return <PublicReportView token={publicReportToken} />;
  }

  return <DataSphereApp inviteToken={inviteToken} />;
}

function DataSphereApp({ inviteToken }: { inviteToken: string | null }) {

  const [fbUser, setFbUser] = useState<FirebaseUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);

  const [dbUser, setDbUser] = useState<any>(null);
  const [workspaces, setWorkspaces] = useState<any[]>([]);
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<number>(0);

  const [activeTab, setActiveTab] = useState<NavTab>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      return localStorage.getItem('datasphere_theme') === 'dark';
    } catch {
      return false;
    }
  });

  // Workspace live data
  const [overviewData, setOverviewData] = useState<any>(null);
  const [overviewLoading, setOverviewLoading] = useState(false);
  const [datasetsList, setDatasetsList] = useState<any[]>([]);
  const [membersList, setMembersList] = useState<any[]>([]);
  const [notificationsList, setNotificationsList] = useState<any[]>([]);
  const [selectedDatasetId, setSelectedDatasetId] = useState<number | null>(null);

  // Real-time WebSocket state
  const [onlineCollaborators, setOnlineCollaborators] = useState<any[]>([]);
  const [wsConnected, setWsConnected] = useState(false);
  const [wsVersionTick, setWsVersionTick] = useState(0);
  const wsRef = useRef<WebSocket | null>(null);

  // AI Assistant Drawer
  const [aiDrawerOpen, setAiDrawerOpen] = useState(false);
  const [aiDefaultDsId, setAiDefaultDsId] = useState<number | null>(null);

  // Apply theme to <html>
  useEffect(() => {
    document.documentElement.classList.toggle('dark', isDark);
    try {
      localStorage.setItem('datasphere_theme', isDark ? 'dark' : 'light');
    } catch {
      // ignore storage failure
    }
  }, [isDark]);

  // Listen to Firebase Auth state
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFbUser(user);
      if (user) {
        try {
          setAuthError(null);
          const res = await authFetch('/api/auth/sync', {
            method: 'POST',
            body: JSON.stringify({
              deviceLabel: navigator.userAgent.slice(0, 55),
              inviteToken: inviteToken || undefined,
            }),
          });
          const json = await res.json();
          if (!res.ok) throw new Error(json.error || 'Account sync failed');
          setDbUser(json.user);
          const wsList = json.workspaces || [];
          setWorkspaces(wsList);
          if (wsList.length > 0) {
            setActiveWorkspaceId((prev) => prev || wsList[0].id);
          }
        } catch (err: any) {
          setAuthError(err.message || 'Failed to load workspace account.');
        }
      } else {
        setDbUser(null);
        setWorkspaces([]);
        setActiveWorkspaceId(0);
      }
      setAuthLoading(false);
    });
    return () => unsub();
  }, []);

  const loadWorkspaceData = async (wsId: number) => {
    if (!wsId || !fbUser) return;
    setOverviewLoading(true);
    try {
      const [ovRes, dsRes, colRes, notifRes] = await Promise.all([
        authFetch(`/api/overview?workspaceId=${wsId}`),
        authFetch(`/api/datasets?workspaceId=${wsId}`),
        authFetch(`/api/collaborators?workspaceId=${wsId}`),
        authFetch('/api/notifications'),
      ]);
      if (ovRes.ok) setOverviewData(await ovRes.json());
      if (dsRes.ok) {
        const dsJson = await dsRes.json();
        setDatasetsList(dsJson.datasets || []);
      }
      if (colRes.ok) {
        const colJson = await colRes.json();
        setMembersList(colJson.members || []);
      }
      if (notifRes.ok) {
        const notifJson = await notifRes.json();
        setNotificationsList(notifJson.notifications || []);
      }
    } finally {
      setOverviewLoading(false);
    }
  };

  const refreshWorkspaces = async () => {
    const res = await authFetch('/api/workspaces');
    if (res.ok) {
      const json = await res.json();
      setWorkspaces(json.workspaces || []);
    }
  };

  useEffect(() => {
    if (activeWorkspaceId && fbUser) {
      loadWorkspaceData(activeWorkspaceId);
    }
  }, [activeWorkspaceId, fbUser, wsVersionTick]);

  // Connect WebSocket for Real-Time Collaboration
  useEffect(() => {
    if (!fbUser || !activeWorkspaceId) return;
    let closedByCleanup = false;
    let reconnectTimer: ReturnType<typeof setTimeout>;

    const connectWs = async () => {
      const token = await getAuthToken();
      if (!token || closedByCleanup) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const nameParam = encodeURIComponent(dbUser?.displayName || fbUser.displayName || 'User');
      const ws = new WebSocket(
        `${proto}//${window.location.host}/ws?token=${encodeURIComponent(token)}&workspaceId=${activeWorkspaceId}&name=${nameParam}`,
      );
      wsRef.current = ws;

      ws.onopen = () => {
        setWsConnected(true);
      };

      ws.onmessage = (evt) => {
        try {
          const msg = JSON.parse(evt.data);
          if (msg.event === 'presence:update') {
            setOnlineCollaborators(msg.payload?.collaborators || []);
          } else if (
            [
              'record:created',
              'record:updated',
              'record:deleted',
              'record:locked',
              'record:unlocked',
              'comment:created',
              'task:updated',
              'notification:new',
            ].includes(msg.event)
          ) {
            setWsVersionTick((t) => t + 1);
          }
        } catch {
          // ignore
        }
      };

      ws.onclose = () => {
        setWsConnected(false);
        if (!closedByCleanup) {
          reconnectTimer = setTimeout(connectWs, 4000);
        }
      };
    };

    connectWs();

    return () => {
      closedByCleanup = true;
      clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, [fbUser, activeWorkspaceId, dbUser?.displayName]);

  // Broadcast active tab presence over WebSocket
  useEffect(() => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: 'presence:update',
          workspaceId: activeWorkspaceId,
          activeTab,
          datasetId: selectedDatasetId,
        }),
      );
    }
  }, [activeTab, selectedDatasetId, activeWorkspaceId]);

  const handleSignIn = async () => {
    setAuthError(null);
    try {
      await signInWithGoogle();
    } catch (err: any) {
      setAuthError(err.message || 'Sign-in was cancelled or failed.');
    }
  };

  const handleMarkNotificationRead = async (id?: number) => {
    await authFetch('/api/notifications/read', {
      method: 'PATCH',
      body: JSON.stringify(id ? { notificationId: id } : {}),
    });
    const res = await authFetch('/api/notifications');
    if (res.ok) {
      const json = await res.json();
      setNotificationsList(json.notifications || []);
    }
  };

  const handlePinRecommendedChart = async (chart: {
    datasetId: number;
    title: string;
    chartType: string;
    xKey: string;
    yKey: string;
    aggregation: string;
  }) => {
    const dashRes = await authFetch(`/api/dashboards?workspaceId=${activeWorkspaceId}`);
    const dashJson = await dashRes.json();
    let targetDashId = dashJson.dashboards?.[0]?.id;
    if (!targetDashId) {
      const created = await authFetch('/api/dashboards', {
        method: 'POST',
        body: JSON.stringify({ workspaceId: activeWorkspaceId, name: 'AI Insights Dashboard' }),
      });
      const createdJson = await created.json();
      targetDashId = createdJson.dashboard?.id;
    }
    if (targetDashId) {
      await authFetch(`/api/dashboards/${targetDashId}/widgets`, {
        method: 'POST',
        body: JSON.stringify({
          datasetId: chart.datasetId,
          title: chart.title,
          chartType: chart.chartType,
          config: {
            xKey: chart.xKey,
            yKey: chart.yKey,
            aggregation: chart.aggregation,
            color: '#2563EB',
          },
        }),
      });
      setWsVersionTick((t) => t + 1);
    }
  };

  const activeWorkspace = workspaces.find((w) => w.id === activeWorkspaceId) || workspaces[0];
  const unreadCount = notificationsList.filter((n) => !n.isRead).length;

  // Loading Screen
  if (authLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-slate-950">
        <div className="text-sm text-slate-500 dark:text-slate-400">Loading DataSphere...</div>
      </div>
    );
  }

  // Unauthenticated Landing / Sign-In Screen
  if (!fbUser) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
        <header className="px-6 sm:px-10 py-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-8">
          <span className="text-lg font-bold tracking-tight font-display whitespace-nowrap shrink-0">
            DataSphere
          </span>
          <nav className="hidden md:flex items-center gap-6 text-sm text-slate-600 dark:text-slate-400">
            <span className="whitespace-nowrap shrink-0">Collection Forms</span>
            <span className="whitespace-nowrap shrink-0">Data Cleaning</span>
            <span className="whitespace-nowrap shrink-0">BI Dashboards</span>
            <span className="whitespace-nowrap shrink-0">AI Analyst</span>
          </nav>
          <div className="flex items-center gap-3 shrink-0">
            <button
              onClick={() => setIsDark(!isDark)}
              aria-label="Toggle color theme"
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300"
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              onClick={handleSignIn}
              className="px-4 py-2 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white whitespace-nowrap shrink-0"
            >
              Sign in with Google
            </button>
          </div>
        </header>

        <main className="flex-1 max-w-6xl mx-auto w-full px-6 py-16 grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
          <div className="lg:col-span-7 space-y-6">
            <p className="text-xs font-medium text-blue-600 dark:text-blue-400">
              Collaborative Data Management & Visualization
            </p>
            <h1 className="text-4xl sm:text-5xl font-bold tracking-tight text-slate-900 dark:text-slate-100 leading-[1.15] [text-wrap:balance]">
              Collect, validate, and visualize team datasets in one unified workspace.
            </h1>
            <p className="text-base text-slate-600 dark:text-slate-400 leading-relaxed max-w-xl">
              DataSphere combines structured data entry, Excel and CSV imports, real-time record
              locking, automated quality cleaning, role-based governance, and interactive BI
              dashboards backed by PostgreSQL.
            </p>
            {authError && (
              <p className="text-sm text-rose-600 dark:text-rose-400">{authError}</p>
            )}
            <div className="flex flex-wrap items-center gap-4 pt-2">
              <button
                onClick={handleSignIn}
                className="px-6 py-3 text-sm font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white"
              >
                Continue with Google Workspace
              </button>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                Seeds your starter workspace automatically upon first sign-in
              </span>
            </div>
          </div>

          <div className="lg:col-span-5 grid grid-cols-1 gap-4">
            {[
              {
                icon: Table2,
                title: 'Spreadsheet Imports & Quality Audit',
                desc: 'Detect missing values, duplicates, non-ISO dates, and statistical outliers before records hit reports.',
              },
              {
                icon: GitBranch,
                title: 'Real-Time Collaboration & Locking',
                desc: 'Submit records concurrently over WebSockets with edit locks, version history, and @mentions.',
              },
              {
                icon: ShieldCheck,
                title: '7-Role Access Governance',
                desc: 'Granular permissions for Owners, Admins, Project Managers, Analysts, Contributors, Reviewers, and Viewers.',
              },
            ].map((item) => (
              <div
                key={item.title}
                className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-start gap-4"
              >
                <item.icon className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" />
                <div>
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {item.title}
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 leading-relaxed">
                    {item.desc}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex">
      {/* Desktop Sidebar (256px) */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="h-16 px-6 flex items-center border-b border-slate-200 dark:border-slate-800">
          <span className="text-lg font-bold tracking-tight font-display">DataSphere</span>
        </div>

        <nav className="flex-1 p-3 space-y-0.5 overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center justify-between px-3 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </span>
                {item.id === 'notifications' && unreadCount > 0 && (
                  <span className="font-mono text-[11px] text-blue-600 dark:text-blue-400">
                    {unreadCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-2 text-xs">
          <div className="flex items-center justify-between text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <Radio
                className={`w-3.5 h-3.5 ${wsConnected ? 'text-emerald-600' : 'text-slate-400'}`}
              />
              {wsConnected ? 'Live sync active' : 'Connecting...'}
            </span>
            <span className="font-mono tabular-nums">{onlineCollaborators.length} online</span>
          </div>
          <div className="flex items-center justify-between pt-1">
            <div className="min-w-0">
              <p className="font-medium text-slate-900 dark:text-slate-100 truncate">
                {dbUser?.displayName || fbUser.displayName}
              </p>
              <p className="text-[11px] text-slate-500 truncate">{activeWorkspace?.role}</p>
            </div>
            <button
              onClick={() => logOut()}
              title="Sign out"
              className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/50"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-64 max-w-[80vw] bg-white dark:bg-slate-900 h-full flex flex-col border-r border-slate-200 dark:border-slate-800">
            <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
              <span className="text-lg font-bold font-display">DataSphere</span>
              <button onClick={() => setMobileMenuOpen(false)} className="p-1">
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-0.5 overflow-y-auto">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center justify-between px-3 py-2.5 text-xs font-medium rounded-lg ${
                      activeTab === item.id
                        ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className="w-4 h-4" />
                      <span>{item.label}</span>
                    </span>
                    {item.id === 'notifications' && unreadCount > 0 && (
                      <span className="font-mono text-blue-600">{unreadCount}</span>
                    )}
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Header */}
        <header className="h-16 px-4 sm:px-6 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-700"
              aria-label="Open menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 min-w-0">
              <select
                value={activeWorkspaceId || ''}
                onChange={(e) => setActiveWorkspaceId(Number(e.target.value))}
                className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 max-w-[200px] truncate"
              >
                {workspaces.map((ws) => (
                  <option key={ws.id} value={ws.id}>
                    {ws.name}
                  </option>
                ))}
              </select>
              <span className="hidden sm:inline" aria-hidden="true">
                /
              </span>
              <span className="hidden sm:inline font-medium text-slate-800 dark:text-slate-200 capitalize truncate">
                {activeTab.replace('-', ' ')}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              onClick={() => {
                setAiDefaultDsId(selectedDatasetId || datasetsList[0]?.id || null);
                setAiDrawerOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5 text-blue-600" />
              <span className="hidden sm:inline">AI Assistant</span>
            </button>

            <button
              onClick={() => setActiveTab('notifications')}
              aria-label="Notifications"
              className="relative p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-blue-600 text-white text-[10px] font-mono flex items-center justify-center">
                  {unreadCount}
                </span>
              )}
            </button>

            <button
              onClick={() => setIsDark(!isDark)}
              aria-label="Toggle theme"
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </header>

        {/* Workspace Viewport */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {activeTab === 'overview' && (
            <OverviewView
              data={overviewData}
              loading={overviewLoading}
              onNavigate={(tab, dsId) => {
                if (dsId) setSelectedDatasetId(dsId);
                setActiveTab(tab as NavTab);
              }}
              onOpenAiAssistant={() => {
                setAiDefaultDsId(datasetsList[0]?.id || null);
                setAiDrawerOpen(true);
              }}
            />
          )}

          {activeTab === 'projects' && activeWorkspaceId > 0 && (
            <ProjectsView
              workspaceId={activeWorkspaceId}
              members={membersList}
              datasets={datasetsList}
              onOpenDataset={(dsId) => {
                setSelectedDatasetId(dsId);
                setActiveTab('datasets');
              }}
            />
          )}

          {activeTab === 'workspaces' && (
            <WorkspacesView
              workspaces={workspaces}
              activeWorkspaceId={activeWorkspaceId}
              onSelectWorkspace={(wsId) => {
                setActiveWorkspaceId(wsId);
                setSelectedDatasetId(null);
              }}
              onRefreshWorkspaces={refreshWorkspaces}
            />
          )}

          {activeTab === 'datasets' && activeWorkspaceId > 0 && (
            <DatasetsView
              workspaceId={activeWorkspaceId}
              currentUserId={dbUser?.id || 0}
              currentUserRole={activeWorkspace?.role || 'Viewer'}
              selectedDatasetId={selectedDatasetId}
              onSelectDataset={setSelectedDatasetId}
              onOpenAiAssistant={(dsId) => {
                setAiDefaultDsId(dsId);
                setAiDrawerOpen(true);
              }}
              wsVersionTick={wsVersionTick}
            />
          )}

          {activeTab === 'data-entry' && activeWorkspaceId > 0 && (
            <DataEntryView
              workspaceId={activeWorkspaceId}
              datasets={datasetsList}
              onSubmitted={() => setWsVersionTick((t) => t + 1)}
            />
          )}

          {activeTab === 'forms' && activeWorkspaceId > 0 && (
            <FormsView workspaceId={activeWorkspaceId} datasets={datasetsList} />
          )}

          {activeTab === 'collaborators' && activeWorkspaceId > 0 && (
            <CollaboratorsView
              workspaceId={activeWorkspaceId}
              currentUserRole={activeWorkspace?.role || 'Viewer'}
              onlineCollaborators={onlineCollaborators}
            />
          )}

          {activeTab === 'analytics' && (
            <AnalyticsView
              datasets={datasetsList}
              onOpenAiAssistant={(dsId) => {
                setAiDefaultDsId(dsId);
                setAiDrawerOpen(true);
              }}
            />
          )}

          {activeTab === 'dashboards' && activeWorkspaceId > 0 && (
            <DashboardsView
              workspaceId={activeWorkspaceId}
              datasets={datasetsList}
              wsVersionTick={wsVersionTick}
            />
          )}

          {activeTab === 'reports' && activeWorkspaceId > 0 && (
            <ReportsView workspaceId={activeWorkspaceId} datasets={datasetsList} />
          )}

          {activeTab === 'notifications' && (
            <NotificationsView
              notifications={notificationsList}
              onMarkRead={handleMarkNotificationRead}
              onNavigate={(tab, id) => {
                if (tab === 'datasets' && id) setSelectedDatasetId(id);
                setActiveTab(tab as NavTab);
              }}
            />
          )}

          {activeTab === 'settings' && dbUser && activeWorkspace && (
            <SettingsView
              user={dbUser}
              workspace={activeWorkspace}
              onUserUpdated={(u) => setDbUser(u)}
            />
          )}
        </main>
      </div>

      {/* AI Assistant Drawer */}
      <AiAssistantDrawer
        open={aiDrawerOpen}
        onClose={() => setAiDrawerOpen(false)}
        datasets={datasetsList}
        defaultDatasetId={aiDefaultDsId}
        onPinRecommendedChart={handlePinRecommendedChart}
      />
    </div>
  );
}
