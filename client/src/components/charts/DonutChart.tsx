import React from 'react';
import type { OverviewModelSlice } from '../../types';
import { formatNumber } from '../../lib/format';

interface DonutChartProps {
  slices: OverviewModelSlice[];
  total: number;
}

const SLICE_COLORS: Record<OverviewModelSlice['key'], string> = {
  opencode: 'var(--accent-amber)',
  gemini: '#10b981',
  local: '#6366f1'
};

const RADIUS = 64;
const STROKE = 18;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

export const DonutChart: React.FC<DonutChartProps> = ({ slices, total }) => {
  const visible = slices.filter((slice) => slice.count > 0);
  let offset = 0;

  return (
    <div className="flex h-full flex-col items-center justify-center gap-5">
      <div className="relative h-40 w-40 shrink-0">
        <svg viewBox="0 0 160 160" className="h-full w-full -rotate-90" role="img" aria-label="Distribusi model">
          <circle
            cx="80"
            cy="80"
            r={RADIUS}
            fill="none"
            stroke="var(--bg-subtle)"
            strokeWidth={STROKE}
          />
          {visible.map((slice) => {
            const fraction = total > 0 ? slice.count / total : 0;
            const dash = fraction * CIRCUMFERENCE;
            const dashOffset = -offset;
            offset += dash;
            return (
              <circle
                key={slice.key}
                cx="80"
                cy="80"
                r={RADIUS}
                fill="none"
                stroke={SLICE_COLORS[slice.key]}
                strokeWidth={STROKE}
                strokeLinecap="butt"
                strokeDasharray={`${dash} ${CIRCUMFERENCE - dash}`}
                strokeDashoffset={dashOffset}
              />
            );
          })}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="font-mono text-2xl font-semibold tracking-tight text-ink">
            {formatNumber(total)}
          </span>
          <span className="text-[10px] font-medium uppercase tracking-wider text-ink-secondary">
            Total Model
          </span>
        </div>
      </div>

      <ul className="w-full space-y-2">
        {slices.map((slice) => (
          <li key={slice.key} className="flex items-center justify-between gap-3 text-xs">
            <span className="flex min-w-0 items-center gap-2 text-ink-secondary">
              <span
                className="h-2 w-2 shrink-0 rounded-full"
                style={{ backgroundColor: SLICE_COLORS[slice.key] }}
                aria-hidden="true"
              />
              <span className="truncate">{slice.label}</span>
            </span>
            <span className="shrink-0 font-mono text-[11px] font-medium text-ink">
              {formatNumber(slice.count)}
              <span className="ml-1.5 text-ink-muted">{slice.percent}%</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
};
