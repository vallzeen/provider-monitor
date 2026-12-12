import React, { useMemo, useState } from 'react';
import { Play, Search } from 'lucide-react';
import { Modal } from './Modal';
import { CopyButton } from './CopyButton';

export interface ModelListItem {
  id: string;
  name: string;
  detail?: string;
  disabled?: boolean;
}

interface ModelListModalProps {
  open: boolean;
  title: string;
  subtitle?: string;
  models: ModelListItem[];
  onClose: () => void;
  onPlay?: (model: ModelListItem) => void;
  playLabel?: string;
}

export const ModelListModal: React.FC<ModelListModalProps> = ({
  open,
  title,
  subtitle,
  models,
  onClose,
  onPlay,
  playLabel = 'Uji model'
}) => {
  const [query, setQuery] = useState('');

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return models;
    return models.filter(
      (model) =>
        model.name.toLowerCase().includes(needle) || model.id.toLowerCase().includes(needle)
    );
  }, [models, query]);

  return (
    <Modal
      open={open}
      title={title}
      subtitle={subtitle ?? `${models.length} model terdaftar`}
      onClose={onClose}
      size="lg"
    >
      <div className="relative mb-4">
        <Search
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted"
          aria-hidden="true"
        />
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Cari nama atau ID model..."
          aria-label="Cari model"
          className="field h-9 pl-9"
        />
      </div>

      {filtered.length === 0 ? (
        <p className="rounded-lg border border-dashed border-line bg-canvas px-4 py-8 text-center text-sm text-ink-secondary">
          Tidak ada model yang cocok dengan pencarian.
        </p>
      ) : (
        <ul className="divide-y divide-line overflow-hidden rounded-lg border border-line">
          {filtered.map((model) => (
            <li
              key={model.id}
              className="flex items-center gap-3 bg-surface px-3 py-2.5 transition hover:bg-subtle"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-semibold text-ink">
                  {model.name}
                  {model.disabled && (
                    <span className="ml-2 rounded bg-subtle px-1.5 py-0.5 text-[10px] font-medium text-ink-secondary">
                      nonaktif
                    </span>
                  )}
                </p>
                <p className="mt-0.5 truncate font-mono text-[11px] text-ink-secondary">
                  {model.id}
                </p>
                {model.detail && (
                  <p className="mt-0.5 truncate text-[10px] text-ink-muted">{model.detail}</p>
                )}
              </div>
              <CopyButton value={model.id} title={`Salin ID ${model.id}`} />
              {onPlay && (
                <button
                  type="button"
                  onClick={() => onPlay(model)}
                  className="inline-flex shrink-0 items-center gap-1 rounded-md border border-line px-2 py-1 text-[11px] font-medium text-ink-secondary transition hover:border-amber hover:text-ink"
                  title={`${playLabel}: ${model.name}`}
                >
                  <Play className="h-3 w-3" aria-hidden="true" />
                  Play
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
};
