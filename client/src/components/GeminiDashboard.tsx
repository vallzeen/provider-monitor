import React, { useEffect } from 'react';
import type { ToastVariant } from '../types';
import { GeminiPage } from '../pages/GeminiPage';

/**
 * Kompatibilitas lama: komponen ini kini hanya membungkus GeminiPage.
 * Properti signal dipertahankan agar pemanggil lama tidak rusak.
 */
interface GeminiDashboardProps {
  onUnauthorized: () => void;
  onToast: (title: string, variant: ToastVariant, description?: string) => void;
  onAccountsCountChange?: (count: number) => void;
  refreshSignal?: number;
  addAccountSignal?: number;
  onRefreshingChange?: (refreshing: boolean) => void;
  onLastRefreshed?: () => void;
}

export const GeminiDashboard: React.FC<GeminiDashboardProps> = ({
  onUnauthorized,
  onToast,
  onAccountsCountChange,
  addAccountSignal = 0,
  onRefreshingChange
}) => {
  useEffect(() => {
    onRefreshingChange?.(false);
  }, [onRefreshingChange]);

  return (
    <GeminiPage
      searchQuery=""
      onUnauthorized={onUnauthorized}
      onToast={onToast}
      onAccountsCountChange={onAccountsCountChange}
      addSignal={addAccountSignal}
    />
  );
};

export default GeminiDashboard;
