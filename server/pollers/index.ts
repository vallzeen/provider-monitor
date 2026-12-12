import {
  loadProbeTargets,
  probeProvider,
  type ProbeTarget,
  type ProviderProbeResult
} from '../providers/probeProvider.js';
import {
  ConcurrencyLimiter,
  MAX_CONCURRENT_PROBES,
  sharedStatusCache,
  StatusCache
} from './statusCache.js';

export interface ProviderStatusEntry {
  id: string;
  name: string;
  cached: boolean;
  status: ProviderProbeResult;
}

export interface StatusPollerOptions {
  loadTargets?: () => Promise<ProbeTarget[]>;
  probe?: (target: ProbeTarget) => Promise<ProviderProbeResult>;
  cache?: StatusCache<ProviderProbeResult>;
  concurrency?: number;
}

export class StatusPoller {
  private readonly loadTargets: () => Promise<ProbeTarget[]>;
  private readonly probe: (target: ProbeTarget) => Promise<ProviderProbeResult>;
  private readonly cache: StatusCache<ProviderProbeResult>;
  private readonly limiter: ConcurrencyLimiter;
  private readonly inFlight = new Map<string, Promise<ProviderProbeResult>>();

  constructor(options: StatusPollerOptions = {}) {
    this.loadTargets = options.loadTargets ?? (() => loadProbeTargets());
    this.probe = options.probe ?? ((target) => probeProvider(target));
    this.cache =
      options.cache ??
      (options.loadTargets || options.probe
        ? new StatusCache<ProviderProbeResult>()
        : sharedStatusCache);
    this.limiter = new ConcurrencyLimiter(options.concurrency ?? MAX_CONCURRENT_PROBES);
  }

  async getAll(refresh = false): Promise<ProviderStatusEntry[]> {
    const targets = await this.loadTargets();
    this.cache.retain(targets.map((target) => target.id));
    return Promise.all(targets.map((target) => this.resolve(target, refresh)));
  }

  async refreshOne(id: string): Promise<ProviderStatusEntry | undefined> {
    const targets = await this.loadTargets();
    const target = targets.find((item) => item.id === id);
    return target ? this.resolve(target, true) : undefined;
  }

  private async resolve(target: ProbeTarget, refresh: boolean): Promise<ProviderStatusEntry> {
    const cachedValue = refresh ? undefined : this.cache.get(target.id);
    if (cachedValue) {
      return { id: target.id, name: target.name, cached: true, status: cachedValue };
    }
    return { id: target.id, name: target.name, cached: false, status: await this.probeOnce(target) };
  }

  // Probe yang sedang berjalan untuk provider yang sama dipakai bersama, bukan diulang.
  private probeOnce(target: ProbeTarget): Promise<ProviderProbeResult> {
    const pending = this.inFlight.get(target.id);
    if (pending) return pending;

    const request = this.limiter
      .run(() => this.probe(target))
      .then((result) => {
        this.cache.set(target.id, result);
        return result;
      })
      .finally(() => this.inFlight.delete(target.id));

    this.inFlight.set(target.id, request);
    return request;
  }
}
