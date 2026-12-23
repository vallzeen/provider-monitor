import React, { useState } from 'react';
import { ChevronDown } from 'lucide-react';
import type { NormalizedProvider } from '../types';
import { formatLatency, providerStatus } from '../lib/format';
import { ProviderCard } from './ProviderCard';
import type { ProviderCardProps } from './ProviderCard';
import { StatusBadge } from './StatusBadge';
import { ProviderQuotaSummary } from './ProviderQuotaSummary';

type ProviderTableProps = Omit<ProviderCardProps, 'provider'> & { providers: NormalizedProvider[]; label: string };

export function ProviderTable({ providers, label, onEdit, onDeleted, onOpenModels, onStatusUpdated, onMetaUpdated,
  onUnauthorized, onToast, onRemoveFromCollection, collectionLabel }: ProviderTableProps) {
  const [openProviderId, setOpenProviderId] = useState<string | null>(null);
  return (
  <div className="card overflow-x-auto" tabIndex={0} aria-label={label} role="region">
    <table className="data-table w-full">
      <thead className="bg-subtle">
        <tr>
          {['Provider', 'Status', 'Latensi', 'Endpoint', 'Kuota', 'Model', 'Aksi'].map((label) => (
            <th key={label} scope="col">{label}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {providers.map((provider) => {
          const expanded = provider.id === openProviderId;
          const status = providerStatus(provider.status?.online, provider.status?.errorMessage ?? provider.status?.message);
          return (
            <React.Fragment key={provider.id}>
              <tr>
                <td>
                  <div className="flex min-w-28 items-center gap-2.5">
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-brand-soft font-mono text-xs font-semibold uppercase text-brand" aria-hidden="true">{provider.name.trim().slice(0, 2)}</span>
                    <div>
                      <p className="font-semibold text-ink">{provider.name}</p>
                      <p className="break-all font-mono text-xs text-ink-muted">{provider.id}</p>
                    </div>
                  </div>
                </td>
                <td><StatusBadge label={status.label} tone={status.tone} /></td>
                <td className="whitespace-nowrap font-mono text-meta">{formatLatency(provider.status?.latencyMs)}</td>
                <td className="max-w-72 break-all font-mono text-xs text-ink-secondary">{provider.baseURL || '—'}</td>
                <td><ProviderQuotaSummary status={provider.status} compact /></td>
                <td>
                  <button type="button" onClick={() => onOpenModels(provider)} className="whitespace-nowrap font-medium text-brand hover:underline">
                    {provider.models.length} model
                  </button>
                </td>
                <td>
                  <button type="button" aria-expanded={expanded} aria-label={`Kelola ${provider.name}`} onClick={() => setOpenProviderId(expanded ? null : provider.id)} className="btn-secondary inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium">
                    Kelola <ChevronDown className={`h-3.5 w-3.5 ${expanded ? 'rotate-180' : ''}`} aria-hidden="true" />
                  </button>
                </td>
              </tr>
              {expanded && (
                <tr className="bg-canvas">
                  <td colSpan={7}>
                    <ProviderCard provider={provider} onEdit={onEdit} onDeleted={onDeleted}
                      onOpenModels={onOpenModels} onStatusUpdated={onStatusUpdated} onMetaUpdated={onMetaUpdated}
                      onUnauthorized={onUnauthorized} onToast={onToast}
                      onRemoveFromCollection={onRemoveFromCollection} collectionLabel={collectionLabel} />
                  </td>
                </tr>
              )}
            </React.Fragment>
          );
        })}
      </tbody>
    </table>
  </div>
  );
}
