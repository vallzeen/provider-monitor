import React, { useCallback, useEffect, useMemo, useState } from 'react';

import type {
  HealthLogStatus,
  NormalizedProvider,
  NormalizedStatus,
  OverviewRange,
  OverviewResponse,
  PageId,
  ProviderStatusInfo,
  ToastMessage,
  ToastVariant
} from './types';
import {
  UnauthorizedError,
  fetchConfigView,
  fetchOverview,
  fetchProviders,
  fetchStatuses,
  normalizeStatus
} from './lib/api';
import { formatRelative } from './lib/format';
import { LoginModal } from './components/LoginModal';
import { NAV_ITEMS, Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { ToastContainer } from './components/ToastContainer';
import { ProviderFormModal } from './components/ProviderFormModal';
import { ModelListModal, type ModelListItem } from './components/ModelListModal';
import { TestDock } from './components/TestDock';
import { OverviewPage } from './pages/OverviewPage';
import { ProvidersPage } from './pages/ProvidersPage';
import { FreeChinesePage } from './pages/FreeChinesePage';
import { GeminiPage } from './pages/GeminiPage';
import { PlaygroundPage } from './pages/PlaygroundPage';
import { RoutingPage } from './pages/RoutingPage';
import { LogsPage } from './pages/LogsPage';
import { ConfigPage } from './pages/ConfigPage';

type FilterMode = 'all' | 'online' | 'offline' | 'active' | 'inactive';

const APP_VERSION = 'v1.0';
const SIDEBAR_COLLAPSED_STORAGE_KEY = 'provider-monitor-sidebar-collapsed';

interface TestTarget {
  providerId: string;
  providerName: string;
  modelKey: string;
}

function mergeStatusIntoProvider(
  provider: NormalizedProvider,
  incoming?: NormalizedStatus
): NormalizedProvider {
  if (!incoming) return provider;
  const lastChecked =
    incoming.lastChecked ??
    incoming.checkedAt ??
    provider.status?.lastChecked ??
    provider.status?.checkedAt;
  const hasIncomingAutoQuota =
    incoming.quotaSource === 'billing-api' || incoming.quotaSource === 'rate-limit-header';
  const quotaSource = incoming.quotaSource ?? provider.status?.quotaSource;
  return {
    ...provider,
    status: {
      ...(provider.status ?? {}),
      ...incoming,
      providerId: incoming.providerId ?? provider.id,
      checkedAt: incoming.checkedAt ?? lastChecked,
      lastChecked,
      quotaSource,
      remainingCredits: hasIncomingAutoQuota
        ? incoming.remainingCredits
        : incoming.remainingCredits ?? provider.status?.remainingCredits,
      totalCredits: hasIncomingAutoQuota
        ? incoming.totalCredits
        : incoming.totalCredits ?? provider.status?.totalCredits,
      usedCredits: hasIncomingAutoQuota
        ? incoming.usedCredits
        : incoming.usedCredits ?? provider.status?.usedCredits,
      creditUnit: hasIncomingAutoQuota
        ? incoming.creditUnit
        : incoming.creditUnit ?? provider.status?.creditUnit,
      rateLimitRemaining: hasIncomingAutoQuota
        ? incoming.rateLimitRemaining
        : incoming.rateLimitRemaining ?? provider.status?.rateLimitRemaining,
      quota: hasIncomingAutoQuota ? incoming.quota : incoming.quota ?? provider.status?.quota,
      hasQuota: hasIncomingAutoQuota
        ? incoming.hasQuota ?? true
        : incoming.hasQuota ?? provider.status?.hasQuota,
      credits: hasIncomingAutoQuota
        ? incoming.credits
        : incoming.credits ?? provider.status?.credits
    }
  };
}

function findMatchingStatus(
  providerId: string,
  statusMap: Record<string, NormalizedStatus>
): NormalizedStatus | undefined {
  const direct = statusMap[providerId];
  if (direct && (!direct.providerId || direct.providerId === providerId)) {
    return direct;
  }
  return Object.values(statusMap).find((item) => item.providerId === providerId);
}

function mergeStatusesIntoProviders(
  list: NormalizedProvider[],
  statusMap: Record<string, NormalizedStatus>
): NormalizedProvider[] {
  return list.map((provider) =>
    mergeStatusIntoProvider(provider, findMatchingStatus(provider.id, statusMap))
  );
}

export function App() {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [forceLogin, setForceLogin] = useState(false);
  const [page, setPage] = useState<PageId>('overview');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [searchQuery, setSearchQuery] = useState('');
  const [range, setRange] = useState<OverviewRange>('24h');

  const [providers, setProviders] = useState<NormalizedProvider[]>([]);
  const [providersLoading, setProvidersLoading] = useState(false);
  const [filterMode, setFilterMode] = useState<FilterMode>('all');

  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [geminiCount, setGeminiCount] = useState(0);
  const [configSyncedAt, setConfigSyncedAt] = useState<string | null>(null);
  const [configExists, setConfigExists] = useState(false);
  const [serverOnline, setServerOnline] = useState(true);

  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingProvider, setEditingProvider] = useState<NormalizedProvider | null>(null);
  const [modelProvider, setModelProvider] = useState<NormalizedProvider | null>(null);
  const [testTarget, setTestTarget] = useState<TestTarget | null>(null);

  const [logsInitialStatus, setLogsInitialStatus] = useState<HealthLogStatus | 'all'>('all');

  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const toggleSidebarCollapsed = useCallback(() => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, String(next));
      } catch {
        // Penyimpanan tidak tersedia (mis. mode privat). Status tetap berlaku untuk sesi ini.
      }
      return next;
    });
  }, []);

  const addToast = useCallback(
    (title: string, variant: ToastVariant = 'info', description?: string) => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev, { id, title, description, variant }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((item) => item.id !== id));
      }, 4200);
    },
    []
  );

  const handleUnauthorized = useCallback(() => {
    setIsAuthenticated(false);
    setForceLogin(true);
    addToast('Sesi berakhir', 'error', 'Silakan login kembali untuk mengakses dashboard.');
  }, [addToast]);

  const loadProviders = useCallback(
    async (refreshStatus = false) => {
      setProvidersLoading(true);
      try {
        const list = await fetchProviders();
        setServerOnline(true);
        setProviders((prev) => {
          const previousStatusMap: Record<string, NormalizedStatus> = {};
          for (const item of prev) {
            if (item.status) previousStatusMap[item.id] = item.status;
          }
          return mergeStatusesIntoProviders(list, previousStatusMap);
        });
      } catch (error) {
        if (error instanceof UnauthorizedError) {
          handleUnauthorized();
          return;
        }
        setServerOnline(false);
        return;
      } finally {
        setProvidersLoading(false);
      }

      try {
        const freshStatuses = await fetchStatuses(refreshStatus);
        setProviders((prev) => mergeStatusesIntoProviders(prev, freshStatuses));
      } catch (error) {
        if (error instanceof UnauthorizedError) {
          handleUnauthorized();
        }
      }
    },
    [handleUnauthorized]
  );

  const loadOverview = useCallback(
    async (targetRange: OverviewRange) => {
      setOverviewLoading(true);
      try {
        const data = await fetchOverview(targetRange);
        setOverview(data);
        setServerOnline(true);
      } catch (error) {
        if (error instanceof UnauthorizedError) {
          handleUnauthorized();
          return;
        }
        setServerOnline(false);
      } finally {
        setOverviewLoading(false);
      }
    },
    [handleUnauthorized]
  );

  const loadConfigMeta = useCallback(async () => {
    try {
      const view = await fetchConfigView();
      setConfigExists(view.exists);
      setConfigSyncedAt(view.lastBackupAt ?? view.updatedAt ?? null);
    } catch (error) {
      if (error instanceof UnauthorizedError) {
        handleUnauthorized();
      }
    }
  }, [handleUnauthorized]);

  useEffect(() => {
    if (!isAuthenticated) return;
    void loadProviders(false);
    void loadConfigMeta();
    // Range-driven overview loading lives in its own effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAuthenticated, loadProviders, loadConfigMeta]);

  useEffect(() => {
    if (!isAuthenticated) return;
    void loadOverview(range);
  }, [isAuthenticated, range, loadOverview]);

  // Segarkan KPI setelah hasil health check masuk, agar angka provider aktif dan
  // peringatan memakai snapshot status yang sama dengan kartu provider.
  const statusSignature = useMemo(
    () =>
      providers
        .filter((provider) => provider.status)
        .map((provider) => `${provider.id}:${provider.status?.online ? 1 : 0}`)
        .join('|'),
    [providers]
  );

  useEffect(() => {
    if (!isAuthenticated || !statusSignature) return;
    void loadOverview(range);
    // Range sudah ditangani effect di atas; di sini cukup reaksi terhadap status.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusSignature]);

  const handleAuthenticated = useCallback(() => {
    setIsAuthenticated(true);
    setForceLogin(false);
  }, []);

  const handleRefreshAll = async () => {
    setRefreshing(true);
    try {
      const freshStatuses = await fetchStatuses(true);
      setProviders((prev) => mergeStatusesIntoProviders(prev, freshStatuses));
      await Promise.all([loadOverview(range), loadProviders(false), loadConfigMeta()]);
      const count = Object.keys(freshStatuses).length;
      addToast(
        'Status diperbarui',
        'success',
        count > 0
          ? `${count} provider diperiksa. Riwayat health check ikut diperbarui.`
          : 'Pemeriksaan status selesai.'
      );
    } catch (error) {
      if (error instanceof UnauthorizedError) {
        handleUnauthorized();
        return;
      }
      addToast(
        'Gagal refresh status',
        'error',
        error instanceof Error ? error.message : 'Tidak dapat mengambil status dari server.'
      );
    } finally {
      setRefreshing(false);
    }
  };

  const handleOpenCreate = () => {
    setEditingProvider(null);
    setFormModalOpen(true);
  };

  const handleAddProviderFromOverview = () => {
    setPage('providers');
    handleOpenCreate();
  };

  const handleOpenEdit = (provider: NormalizedProvider) => {
    setEditingProvider(provider);
    setFormModalOpen(true);
  };

  const handleProviderDeleted = (id: string) => {
    setProviders((prev) => prev.filter((item) => item.id !== id));
    void loadProviders(false);
    void loadOverview(range);
    void loadConfigMeta();
  };

  const handleProviderStatusUpdated = useCallback(
    (providerId: string, updatedStatus: ProviderStatusInfo) => {
      const normalizedStatus = normalizeStatus({ ...updatedStatus, providerId }, providerId);
      if (!normalizedStatus) return;
      setProviders((prev) =>
        prev.map((provider) =>
          provider.id === providerId
            ? mergeStatusIntoProvider(provider, normalizedStatus)
            : provider
        )
      );
    },
    []
  );

  const alertCount = useMemo(
    () => providers.filter((provider) => provider.status?.online === false).length,
    [providers]
  );

  const modelItems: ModelListItem[] = useMemo(
    () =>
      (modelProvider?.models ?? []).map((model) => ({
        id: model.key,
        name: model.name,
        detail:
          model.modelID && model.modelID !== model.name
            ? model.modelID
            : model.contextLimit
              ? `${Math.round(model.contextLimit / 1000)}k context`
              : undefined,
        disabled: model.disabled
      })),
    [modelProvider]
  );

  const syncLabel = configExists ? 'Config Synced' : 'Config Pending';
  const syncDetail = configExists
    ? `opencode.json${configSyncedAt ? ` · ${formatRelative(configSyncedAt)}` : ''}`
    : 'opencode.json global · belum terbaca';

  const renderPage = () => {
    switch (page) {
      case 'providers':
        return (
          <ProvidersPage
            providers={providers}
            loading={providersLoading}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            refreshing={refreshing}
            onRefresh={handleRefreshAll}
            filterMode={filterMode}
            onFilterChange={setFilterMode}
            onAdd={handleOpenCreate}
            onEdit={handleOpenEdit}
            onDeleted={handleProviderDeleted}
            onOpenModels={setModelProvider}
            onStatusUpdated={handleProviderStatusUpdated}
            onMetaUpdated={() => loadProviders(false)}
            onUnauthorized={handleUnauthorized}
            onToast={addToast}
          />
        );
      case 'free-chinese':
        return (
          <FreeChinesePage
            providers={providers}
            loading={providersLoading}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            refreshing={refreshing}
            onRefresh={handleRefreshAll}
            onEdit={handleOpenEdit}
            onDeleted={handleProviderDeleted}
            onOpenModels={setModelProvider}
            onStatusUpdated={handleProviderStatusUpdated}
            onMetaUpdated={() => loadProviders(false)}
            onUnauthorized={handleUnauthorized}
            onToast={addToast}
          />
        );
      case 'gemini':
        return (
          <GeminiPage
            searchQuery={searchQuery}
            onUnauthorized={handleUnauthorized}
            onToast={addToast}
            onAccountsCountChange={setGeminiCount}
          />
        );
      case 'playground':
        return <PlaygroundPage onUnauthorized={handleUnauthorized} onToast={addToast} />;
      case 'routing':
        return <RoutingPage onUnauthorized={handleUnauthorized} onToast={addToast} />;
      case 'logs':
        return (
          <LogsPage
            initialStatus={logsInitialStatus}
            onUnauthorized={handleUnauthorized}
            onToast={addToast}
          />
        );
      case 'config':
        return (
          <ConfigPage
            onUnauthorized={handleUnauthorized}
            onToast={addToast}
            onSynced={() => {
              void loadConfigMeta();
              void loadOverview(range);
            }}
          />
        );
      case 'overview':
      default:
        return (
          <OverviewPage
            data={overview}
            loading={overviewLoading}
            refreshing={refreshing}
            onRefreshAll={handleRefreshAll}
            onOpenConfig={() => setPage('config')}
            onAddProvider={handleAddProviderFromOverview}
            onOpenLogs={() => {
              setLogsInitialStatus('all');
              setPage('logs');
            }}
          />
        );
    }
  };

  return (
    <LoginModal forceOpen={forceLogin} onAuthenticated={handleAuthenticated}>
      <div className="min-h-screen bg-canvas text-ink">
        <Sidebar
          page={page}
          onNavigate={(next) => {
            if (next === 'logs') setLogsInitialStatus('all');
            setPage(next);
          }}
          syncLabel={syncLabel}
          syncDetail={syncDetail}
          open={sidebarOpen}
          onClose={() => setSidebarOpen(false)}
          version={APP_VERSION}
          collapsed={sidebarCollapsed}
          onToggleCollapsed={toggleSidebarCollapsed}
        />

        <div
          className={`app-content ${sidebarCollapsed ? 'md:pl-[72px]' : 'md:pl-[224px]'}`}
        >
          <TopBar
            pageLabel={NAV_ITEMS.find((item) => item.id === page)?.label ?? 'Overview'}
            onOpenMenu={() => setSidebarOpen(true)}
            searchQuery={searchQuery}
            onSearchChange={setSearchQuery}
            range={range}
            onRangeChange={setRange}
            alertCount={alertCount}
            onOpenAlerts={() => {
              setLogsInitialStatus('all');
              setPage('logs');
            }}
            serverOnline={serverOnline}
            serverLabel={serverOnline ? 'Local / Network Active' : 'Server Offline'}
            configLabel="opencode.json · local first"
          />

          <main className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 lg:px-7">
            <div key={page} className="tab-content-enter">
              {renderPage()}
            </div>
          </main>
        </div>

        <ProviderFormModal
          open={formModalOpen}
          provider={editingProvider}
          onClose={() => {
            setFormModalOpen(false);
            setEditingProvider(null);
          }}
          onSaved={() => {
            void loadProviders(false);
            void loadOverview(range);
            void loadConfigMeta();
          }}
          onUnauthorized={handleUnauthorized}
          onToast={addToast}
        />

        <ModelListModal
          open={modelProvider !== null}
          title={modelProvider ? `Model ${modelProvider.name}` : 'Daftar Model'}
          subtitle={
            modelProvider
              ? `${modelProvider.models.length} model terdaftar untuk provider ini`
              : undefined
          }
          models={modelItems}
          onClose={() => setModelProvider(null)}
          onPlay={(model) => {
            if (!modelProvider) return;
            setTestTarget({
              providerId: modelProvider.id,
              providerName: modelProvider.name,
              modelKey: model.id
            });
            setModelProvider(null);
          }}
        />

        <TestDock
          open={testTarget !== null}
          source="opencode"
          providerId={testTarget?.providerId ?? ''}
          providerName={testTarget?.providerName ?? ''}
          modelKey={testTarget?.modelKey ?? ''}
          onClose={() => setTestTarget(null)}
          onUnauthorized={handleUnauthorized}
          onToast={addToast}
          onTested={() => {
            void loadProviders(false);
            void loadOverview(range);
          }}
        />

        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </div>
    </LoginModal>
  );
}

export default App;
