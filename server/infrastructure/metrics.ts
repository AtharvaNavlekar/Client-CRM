// Minimal, zero-dependency Prometheus-compatible metrics registry

interface MetricLabels {
  [key: string]: string | number;
}

export const DEFAULT_MAX_SERIES_PER_METRIC = 500;
const OVERFLOW_LABEL_KEY = JSON.stringify({ __overflow__: 'true' });

export function escapePrometheusLabelValue(value: string | number): string {
  return String(value)
    .replace(/\\/g, '\\\\')
    .replace(/\r/g, '\\r')
    .replace(/\n/g, '\\n')
    .replace(/"/g, '\\"');
}

function sanitizeLabelKey(key: string): string {
  const sanitized = key.replace(/[^a-zA-Z0-9_]/g, '_');
  return /^[a-zA-Z_]/.test(sanitized) ? sanitized : `_${sanitized}`;
}

function serializeLabelKey(labels: MetricLabels): string {
  const normalized: Record<string, string> = {};
  for (const k of Object.keys(labels).sort()) {
    normalized[sanitizeLabelKey(k)] = String(labels[k]);
  }
  return JSON.stringify(normalized);
}

function formatLabels(serializedKey: string): string {
  const parsed = JSON.parse(serializedKey) as Record<string, string>;
  return Object.entries(parsed)
    .map(([k, v]) => `${sanitizeLabelKey(k)}="${escapePrometheusLabelValue(v)}"`)
    .join(',');
}

export class Counter {
  private values: Map<string, number> = new Map();
  private readonly maxSeries: number;

  constructor(
    public name: string,
    public help: string,
    maxSeries: number = DEFAULT_MAX_SERIES_PER_METRIC
  ) {
    this.maxSeries = Math.max(1, maxSeries);
  }

  private resolveKey(labels: MetricLabels): string {
    const candidate = serializeLabelKey(labels);
    if (this.values.has(candidate)) return candidate;
    if (this.values.size >= this.maxSeries) return OVERFLOW_LABEL_KEY;
    return candidate;
  }

  inc(labels: MetricLabels = {}, value: number = 1) {
    const key = this.resolveKey(labels);
    const current = this.values.get(key) || 0;
    this.values.set(key, current + value);
  }

  seriesCount(): number {
    return this.values.size;
  }

  toString(): string {
    let out = `# HELP ${this.name} ${this.help}\n# TYPE ${this.name} counter\n`;
    for (const [key, val] of this.values.entries()) {
      const labelStr = formatLabels(key);
      out += `${this.name}${labelStr ? `{${labelStr}}` : ''} ${val}\n`;
    }
    return out;
  }
}

export class Histogram {
  private buckets: number[];
  private values: Map<string, { count: number; sum: number; buckets: number[] }> = new Map();
  private readonly maxSeries: number;

  constructor(
    public name: string,
    public help: string,
    buckets: number[] = [10, 50, 100, 250, 500, 1000, 5000],
    maxSeries: number = DEFAULT_MAX_SERIES_PER_METRIC
  ) {
    this.buckets = buckets;
    this.maxSeries = Math.max(1, maxSeries);
  }

  private resolveKey(labels: MetricLabels): string {
    const candidate = serializeLabelKey(labels);
    if (this.values.has(candidate)) return candidate;
    if (this.values.size >= this.maxSeries) return OVERFLOW_LABEL_KEY;
    return candidate;
  }

  observe(labels: MetricLabels = {}, value: number) {
    const key = this.resolveKey(labels);
    if (!this.values.has(key)) {
      this.values.set(key, { count: 0, sum: 0, buckets: new Array(this.buckets.length).fill(0) });
    }

    const entry = this.values.get(key)!;
    entry.count += 1;
    entry.sum += value;

    for (let i = 0; i < this.buckets.length; i++) {
      if (value <= this.buckets[i]) {
        entry.buckets[i] += 1;
      }
    }
  }

  seriesCount(): number {
    return this.values.size;
  }

  toString(): string {
    let out = `# HELP ${this.name} ${this.help}\n# TYPE ${this.name} histogram\n`;
    for (const [key, val] of this.values.entries()) {
      const labelStr = formatLabels(key);
      const prefix = labelStr ? `{${labelStr},` : '{';

      let cumulative = 0;
      for (let i = 0; i < this.buckets.length; i++) {
        cumulative += val.buckets[i];
        out += `${this.name}_bucket${prefix}le="${this.buckets[i]}"} ${cumulative}\n`;
      }
      out += `${this.name}_bucket${prefix}le="+Inf"} ${val.count}\n`;
      out += `${this.name}_sum${labelStr ? `{${labelStr}}` : ''} ${val.sum}\n`;
      out += `${this.name}_count${labelStr ? `{${labelStr}}` : ''} ${val.count}\n`;
    }
    return out;
  }
}

export class MetricsRegistry {
  private counters: Map<string, Counter> = new Map();
  private histograms: Map<string, Histogram> = new Map();

  createCounter(name: string, help: string, maxSeries?: number): Counter {
    const counter = new Counter(name, help, maxSeries);
    this.counters.set(name, counter);
    return counter;
  }

  createHistogram(name: string, help: string, buckets?: number[], maxSeries?: number): Histogram {
    const histogram = new Histogram(name, help, buckets, maxSeries);
    this.histograms.set(name, histogram);
    return histogram;
  }

  metrics(): string {
    let out = '';
    for (const counter of this.counters.values()) {
      out += counter.toString() + '\n';
    }
    for (const histogram of this.histograms.values()) {
      out += histogram.toString() + '\n';
    }
    return out;
  }
}

export const metricsRegistry = new MetricsRegistry();

// Define canonical metrics

export const httpRequestCount = metricsRegistry.createCounter('http_requests_total', 'Total HTTP requests');
export const httpRequestDuration = metricsRegistry.createHistogram('http_request_duration_ms', 'HTTP request duration in ms');

export const authFailureCount = metricsRegistry.createCounter('auth_failures_total', 'Total authentication/authorization failures');
export const impersonationAttempts = metricsRegistry.createCounter('impersonation_attempts_total', 'Total impersonation attempts');

export const jobProcessedCount = metricsRegistry.createCounter('job_processed_total', 'Background jobs processed');
export const jobFailedCount = metricsRegistry.createCounter('job_failed_total', 'Background jobs failed');
export const jobDuration = metricsRegistry.createHistogram('job_duration_ms', 'Background job processing duration');

export const aiRequestCount = metricsRegistry.createCounter('ai_requests_total', 'AI requests made');
export const aiErrorCount = metricsRegistry.createCounter('ai_errors_total', 'AI provider errors');
export const aiLatency = metricsRegistry.createHistogram('ai_latency_ms', 'AI provider latency');

export const dbConnectionErrors = metricsRegistry.createCounter('db_connection_errors_total', 'Database connection errors');
export const redisConnectionErrors = metricsRegistry.createCounter('redis_connection_errors_total', 'Redis connection errors');

export const rateLimitRequestsTotal = metricsRegistry.createCounter(
  'rate_limit_requests_total',
  'Total HTTP requests evaluated by rate limiting policies'
);
export const rateLimitExceededTotal = metricsRegistry.createCounter(
  'rate_limit_exceeded_total',
  'Total HTTP requests rejected with 429 due to rate limits'
);
export const rateLimitStoreErrorsTotal = metricsRegistry.createCounter(
  'rate_limit_store_errors_total',
  'Total rate limit backing store errors'
);
export const rateLimitFallbackTotal = metricsRegistry.createCounter(
  'rate_limit_fallback_total',
  'Total rate limit requests processed under fallback/fail-open behavior'
);
export const rateLimitStoreLatencySeconds = metricsRegistry.createHistogram(
  'rate_limit_store_latency_seconds',
  'Rate limit store operation latency in seconds',
  [0.001, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1]
);

