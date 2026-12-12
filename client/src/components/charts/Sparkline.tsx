import React, { useId } from 'react';

interface SparklineProps {
  data: number[];
  stroke?: string;
  height?: number;
  className?: string;
  showDot?: boolean;
}

function buildPath(values: number[], width: number, height: number): string {
  if (values.length === 0) return '';
  const max = Math.max(...values);
  const min = Math.min(...values);
  const span = max - min || 1;
  const step = values.length > 1 ? width / (values.length - 1) : width;
  const points = values.map((value, index) => {
    const x = index * step;
    const y = height - 2 - ((value - min) / span) * (height - 6);
    return [x, y] as const;
  });

  return points
    .map(([x, y], index) => `${index === 0 ? 'M' : 'L'}${x.toFixed(2)},${y.toFixed(2)}`)
    .join(' ');
}

export const Sparkline: React.FC<SparklineProps> = ({
  data,
  stroke = 'var(--accent-amber)',
  height = 30,
  className = 'h-8 w-24',
  showDot = true
}) => {
  const gradientId = useId().replace(/:/g, '');
  const width = 100;
  const values = data.length > 0 ? data : [0, 0];
  const line = buildPath(values, width, height);
  const area = `${line} L${width},${height} L0,${height} Z`;
  const lastValue = values[values.length - 1] ?? 0;
  const max = Math.max(...values);
  const min = Math.min(...values);
  const span = max - min || 1;
  const lastX = width;
  const lastY = height - 2 - ((lastValue - min) / span) * (height - 6);

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className={className}
      preserveAspectRatio="none"
      role="img"
      aria-label="Tren metrik"
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={stroke} stopOpacity="0.32" />
          <stop offset="100%" stopColor={stroke} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={area} fill={`url(#${gradientId})`} />
      <path
        d={line}
        fill="none"
        stroke={stroke}
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
      {showDot && (
        <circle cx={lastX} cy={lastY} r="2.4" fill={stroke} vectorEffect="non-scaling-stroke" />
      )}
    </svg>
  );
};
