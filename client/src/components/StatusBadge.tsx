import React from 'react';
import type { StatusTone } from '../lib/format';
import { statusBadgeClass } from '../lib/format';

interface StatusBadgeProps {
  label: string;
  tone: StatusTone;
  className?: string;
  dot?: boolean;
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({
  label,
  tone,
  className = '',
  dot = true
}) => {
  const dotColor =
    tone === 'online'
      ? 'var(--status-online-dot)'
      : tone === 'warn'
        ? 'var(--status-warn-dot)'
        : tone === 'offline'
          ? 'var(--status-offline-dot)'
          : 'var(--status-unknown-dot)';

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium leading-5 ${statusBadgeClass(
        tone
      )} ${className}`}
    >
      {dot && (
        <span
          className="h-1.5 w-1.5 shrink-0 rounded-full"
          style={{ backgroundColor: dotColor }}
          aria-hidden="true"
        />
      )}
      <span className="whitespace-nowrap">{label}</span>
    </span>
  );
};
