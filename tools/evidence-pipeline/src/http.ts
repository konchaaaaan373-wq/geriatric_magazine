import { origins, minimumInterval, assertPermission } from "./sources.ts";
import type { SourceId } from "./types.ts";
export type FetchPort = (url: string, init?: RequestInit) => Promise<Response>;
export interface Clock {
  now(): number;
  sleep(ms: number): Promise<void>;
}
export const realClock: Clock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
};
export class DeferredRetryError extends Error {
  readonly retryAt: string;
  constructor(retryAt: string) {
    super("Provider requested a later retry");
    this.retryAt = retryAt;
  }
}
export function retryAfterMs(value: string | null, now: number): number | null {
  if (!value) return null;
  if (/^\d+(?:\.\d+)?$/.test(value)) return Number(value) * 1000;
  const t = Date.parse(value);
  return Number.isFinite(t) ? Math.max(0, t - now) : null;
}
export function safeUrl(input: string): string {
  const u = new URL(input);
  for (const k of [...u.searchParams.keys()])
    if (/key|token|email|mailto|secret|password/i.test(k))
      u.searchParams.set(k, "[redacted]");
  return u.toString();
}
export interface RequestObservation {
  source: SourceId;
  url: string;
  status: number | null;
  attempt: number;
  elapsed_ms: number;
  rate_limit_headers?: Record<string, string | null>;
}
export interface HttpOptions {
  live: boolean;
  allowedSources: SourceId[];
  fetcher?: FetchPort;
  clock?: Clock;
  retries?: number;
  maxRequests?: number;
  timeoutMs?: number;
  onObservation?: (r: RequestObservation) => void;
}
export class MetadataHttp {
  private readonly options: HttpOptions;
  private readonly clock: Clock;
  private readonly fetcher: FetchPort;
  private queues = new Map<string, Promise<unknown>>();
  private lastStart = new Map<string, number>();
  private requests = 0;
  constructor(options: HttpOptions) {
    this.options = options;
    this.clock = options.clock ?? realClock;
    this.fetcher = options.fetcher ?? ((u, i) => fetch(u, i));
  }
  async text(source: SourceId, input: URL): Promise<string> {
    if (!this.options.live)
      throw new Error(
        "Network disabled; explicitly enable a one-shot live run",
      );
    if (!this.options.allowedSources.includes(source))
      throw new Error("Source is disabled: " + source);
    if (input.origin !== origins[source])
      throw new Error("Unapproved API origin");
    assertPermission(source, new Date(this.clock.now()).toISOString());
    const previous = this.queues.get(input.origin) ?? Promise.resolve();
    const run = previous
      .catch(() => undefined)
      .then(() => this.perform(source, input));
    this.queues.set(
      input.origin,
      run.catch(() => undefined),
    );
    return run;
  }
  async json<T>(source: SourceId, input: URL): Promise<T> {
    const text = await this.text(source, input);
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new Error("Malformed JSON from " + source);
    }
  }
  private async perform(source: SourceId, input: URL): Promise<string> {
    const maxAttempts = 1 + (this.options.retries ?? 3);
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      if (++this.requests > (this.options.maxRequests ?? 250))
        throw new Error("Per-run HTTP request budget exceeded");
      const wait = Math.max(
        0,
        (this.lastStart.get(input.origin) ?? -Infinity) +
          minimumInterval[source] -
          this.clock.now(),
      );
      if (wait) await this.clock.sleep(wait);
      this.lastStart.set(input.origin, this.clock.now());
      const started = this.clock.now();
      let response: Response;
      let status: number | null = null;
      try {
        response = await this.fetcher(input.toString(), {
          headers: {
            "User-Agent":
              "GeriatricsMagazineWork/0.1 (metadata-only research pilot)",
            Accept: "application/json, application/xml, text/xml",
          },
          signal: AbortSignal.timeout(this.options.timeoutMs ?? 20000),
          redirect: "error",
        });
        status = response.status;
      } catch {
        this.options.onObservation?.({
          source,
          url: safeUrl(input.toString()),
          status,
          attempt,
          elapsed_ms: this.clock.now() - started,
        });
        if (attempt === maxAttempts)
          throw new Error("Network request failed for " + source);
        await this.clock.sleep(500 * 2 ** (attempt - 1));
        continue;
      }
      this.options.onObservation?.({
        source,
        url: safeUrl(input.toString()),
        status,
        attempt,
        elapsed_ms: this.clock.now() - started,
        rate_limit_headers: Object.fromEntries(
          [
            "x-rate-limit-limit",
            "x-rate-limit-interval",
            "x-concurrency-limit",
            "x-api-pool",
          ].map((k) => [k, response.headers.get(k)]),
        ),
      });
      if (response.status === 429 || response.status >= 500) {
        const delay =
          retryAfterMs(response.headers.get("retry-after"), this.clock.now()) ??
          500 * 2 ** (attempt - 1);
        await response.body?.cancel();
        if (delay > 60000)
          throw new DeferredRetryError(
            new Date(this.clock.now() + delay).toISOString(),
          );
        if (attempt === maxAttempts)
          throw new Error(
            "Retry budget exhausted for " +
              source +
              ": HTTP " +
              response.status,
          );
        await this.clock.sleep(delay);
        continue;
      }
      if (!response.ok) {
        await response.body?.cancel();
        throw new Error(
          "API rejected request for " + source + ": HTTP " + response.status,
        );
      }
      const maximum = 12 * 1024 * 1024;
      const reader = response.body?.getReader();
      if (!reader) return "";
      const chunks: Uint8Array[] = [];
      let length = 0;
      try {
        for (;;) {
          const r = await reader.read();
          if (r.done) break;
          length += r.value.length;
          if (length > maximum) {
            await reader.cancel();
            throw new Error("API response exceeded byte budget");
          }
          chunks.push(r.value);
        }
      } finally {
        reader.releaseLock();
      }
      return Buffer.concat(chunks).toString("utf8");
    }
    throw new Error("Unreachable retry state");
  }
}
