import React, { useId, useMemo, useState } from 'react';
import type { OverviewMetricPoint } from '../../types';
import { formatLatency, formatNumber } from '../../lib/format';

interface AreaChartProps {
  data: OverviewMetricPoint[];
  mode: 'latency' | 'requests';
  height?: number;
}

const VIEW_WIDTH = 640;
const VIEW_HEIGHT = 220;
const PADDING_TOP = 16;
const PADDING_BOTTOM = 12;

function smoothPath(points: Array<[number, number]>): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M${points[0][0]},${points[0][1]}`;

  let path = `M${points[0][0].toFixed(2)},${points[0][1].toFixed(2)}`;
  for (let index = 0; index < points.length - 1; index += 1) {
    const p0 = points[index === 0 ? 0 : index - 1];
    const p1 = points[index];
    const p2 = points[index + 1];
    const p3 = points[index + 2] ?? p2;
    const cp1x = p1[0] + (p2[0] - p0[0]) / 6;
    const cp1y = p1[1] + (p2[1] - p0[1]) / 6;
    const cp2x = p2[0] - (p3[0] - p1[0]) / 6;
    const cp2y = p2[1] - (p3[1] - p1[1]) / 6;
    path += ` C${cp1x.toFixed(2)},${cp1y.toFixed(2)} ${cp2x.toFixed(2)},${cp2y.toFixed(
      2
    )} ${p2[0].toFixed(2)},${p2[1].toFixed(2)}`;
  }
  return path;
}

export const AreaChart: React.FC<AreaChartProps> = ({ data, mode, height = 240 }) => {
  const gradientId = useId().replace(/:/g, '');
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const values = useMemo(() => {
    const raw = data.map((point) =>
      mode === 'latency' ? point.latencyMs ?? 0 : point.requests
    );
    return raw;
  }, [data, mode]);

  const maxValue = Math.max(...values, 1);
  const chartHeight = VIEW_HEIGHT - PADDING_TOP - PADDING_BOTTOM;
  const step = values.length > 1 ? VIEW_WIDTH / (values.length - 1) : VIEW_WIDTH;

  const points = values.map((value, index) => {
    const x = index * step;
    const y = PADDING_TOP + chartHeight - (value / maxValue) * chartHeight;
    return [x, y] as const;
  });

  const line = smoothPath(points.map(([x, y]) => [x, y]));
  const area = points.length > 0 ? `${line} L${VIEW_WIDTH},${VIEW_HEIGHT} L0,${VIEW_HEIGHT} Z` : '';

  const gridValues = [0, 0.25, 0.5, 0.75, 1];
  const labelCount = Math.min(6, data.length);
  const labelStep = data.length > 0 ? Math.max(1, Math.floor((data.length - 1) / (labelCount - 1 || 1))) : 1;
  const labels = data.filter((_, index) => index % labelStep === 0).slice(0, labelCount);

  const activePoint = activeIndex !== null ? data[activeIndex] : null;
  const activeValue = activeIndex !== null ? values[activeIndex] : null;

  const handleMove = (event: React.MouseEvent<SVGSVGElement>) => {
    if (data.length === 0) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    const index = Math.round(ratio * (data.length - 1));
    setActiveIndex(index);
  };

  return (
    <div className="relative" style={{ height }}>
      <svg
        viewBox={`0 0 ${VIEW_WIDTH} ${VIEW_HEIGHT}`}
        className="h-full w-full"
        preserveAspectRatio="none"
        onMouseMove={handleMove}
        onMouseLeave={() => setActiveIndex(null)}
        role="img"
        aria-label={mode === 'latency' ? 'Grafik latensi' : 'Grafik permintaan'}
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--accent-amber)" stopOpacity="0.28" />
            <stop offset="100%" stopColor="var(--accent-amber)" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {gridValues.map((fraction) => {
          const y = PADDING_TOP + chartHeight - fraction * chartHeight;
          return (
            <line
              key={fraction}
              x1="0"
              y1={y}
              x2={VIEW_WIDTH}
              y2={y}
              stroke="var(--border-default)"
              strokeWidth="1"
              strokeDasharray={fraction === 0 ? undefined : '4 6'}
              vectorEffect="non-scaling-stroke"
            />
          );
        })}

        {area && <path d={area} fill={`url(#${gradientId})`} />}
        {line && (
          <path
            d={line}
            fill="none"
            stroke="var(--accent-amber)"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        )}

        {activeIndex !== null && points[activeIndex] && (
          <>
            <line
              x1={points[activeIndex][0]}
              y1={PADDING_TOP}
              x2={points[activeIndex][0]}
              y2={VIEW_HEIGHT - PADDING_BOTTOM}
              stroke="var(--border-hover)"
              strokeWidth="1"
              strokeDasharray="3 4"
              vectorEffect="non-scaling-stroke"
            />
            <circle
              cx={points[activeIndex][0]}
              cy={points[activeIndex][1]}
              r="4"
              fill="var(--accent-amber)"
              stroke="var(--bg-surface)"
              strokeWidth="2"
              vectorEffect="non-scaling-stroke"
            />
          </>
        )}
      </svg>

      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-between px-1 text-[11px] font-medium text-ink-muted">
        {labels.map((point, index) => (
          <span key={`${point.label}-${index}`}>{point.label}</span>
        ))}
      </div>

      {activePoint && activeValue !== null && activeIndex !== null && (
        <div
          className="pointer-events-none absolute z-10 -translate-x-1/2 rounded-lg border border-[#2e323d] bg-[#141518] px-2.5 py-2 text-left shadow-overlay"
          style={{
            left: `${data.length > 1 ? (activeIndex / (data.length - 1)) * 100 : 50}%`,
            top: 8
          }}
        >
          <div className="text-[11px] font-medium uppercase tracking-wider text-[#cbd5e1]">
            {activePoint.label}
          </div>
          <div className="mt-0.5 flex items-center gap-1.5 text-xs font-semibold text-white">
            <span className="h-1.5 w-1.5 rounded-full bg-amber" aria-hidden="true" />
            {mode === 'latency'
              ? formatLatency(activePoint.latencyMs)
              : `${formatNumber(activePoint.requests)} request`}
          </div>
          {mode === 'latency' && (
            <div className="mt-0.5 text-[11px] text-[#cbd5e1]">
              {formatNumber(activePoint.requests)} request pada jam ini
            </div>
          )}
        </div>
      )}
    </div>
  );
};
