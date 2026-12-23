import { useEffect, useRef } from 'react';

export function useVisiblePolling(task: () => Promise<void>, intervalMs: number, enabled: boolean) {
  const latestTask = useRef(task);
  useEffect(() => { latestTask.current = task; }, [task]);

  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    let running = false;
    let timer: number | undefined;

    const schedule = () => {
      window.clearTimeout(timer);
      if (!stopped && !document.hidden) timer = window.setTimeout(tick, intervalMs);
    };
    async function tick() {
      if (running || stopped || document.hidden) return;
      running = true;
      try {
        await latestTask.current();
      } finally {
        running = false;
        schedule();
      }
    }
    const visibilityChanged = () => {
      window.clearTimeout(timer);
      if (!document.hidden) void tick();
    };
    visibilityChanged();
    document.addEventListener('visibilitychange', visibilityChanged);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', visibilityChanged);
    };
  }, [enabled, intervalMs]);
}
