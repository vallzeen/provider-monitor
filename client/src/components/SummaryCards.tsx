import type { LucideIcon } from 'lucide-react';
import { formatNumber } from '../lib/format';

interface SummaryItem {
  label: string;
  description: string;
  count: number | null;
  icon: LucideIcon;
}

export function SummaryCards({ items }: { items: SummaryItem[] }) {
  return (
    <dl className="card grid grid-cols-1 divide-y divide-line sm:grid-cols-3 sm:divide-x sm:divide-y-0">
      {items.map(({ label, description, count, icon: Icon }) => (
        <div key={label} className="flex min-h-[74px] items-center gap-3 px-4 py-3">
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-brand-soft text-brand">
            <Icon className="h-4 w-4" aria-hidden="true" />
          </span>
          <div className="min-w-0 flex-1">
            <dt className="label-caps">{label}</dt>
            <dd className="text-xs leading-relaxed text-ink-muted">{description}</dd>
          </div>
          <dd className="shrink-0 font-mono text-xl font-semibold text-ink">
            {count === null ? '—' : formatNumber(count)}
          </dd>
        </div>
      ))}
    </dl>
  );
}
