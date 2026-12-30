function normalizedStatuses(value) {
  if (value === undefined) return null;
  const statuses = Array.isArray(value) ? value : [value];
  if (!statuses.length || statuses.some((status) => !Number.isInteger(status) || status < 100 || status > 599)) {
    throw new TypeError("expectedStatus must contain valid HTTP status codes");
  }
  return statuses;
}

export function validateEndpoint(endpoint) {
  if (!endpoint || typeof endpoint !== "object") throw new TypeError("endpoint must be an object");
  if (typeof endpoint.name !== "string" || !endpoint.name.trim()) throw new TypeError("endpoint.name is required");
  let parsed;
  try { parsed = new URL(endpoint.url); } catch { throw new TypeError(`${endpoint.name}: url must be valid`); }
  if (!["http:", "https:"].includes(parsed.protocol)) throw new TypeError(`${endpoint.name}: url must use http or https`);
  if (endpoint.timeoutMs !== undefined && (!Number.isFinite(endpoint.timeoutMs) || endpoint.timeoutMs < 1)) {
    throw new TypeError(`${endpoint.name}: timeoutMs must be positive`);
  }
  if (endpoint.maxLatencyMs !== undefined && (!Number.isFinite(endpoint.maxLatencyMs) || endpoint.maxLatencyMs < 1)) {
    throw new TypeError(`${endpoint.name}: maxLatencyMs must be positive`);
  }
  normalizedStatuses(endpoint.expectedStatus);
}

export async function checkEndpoint(endpoint, options = {}) {
  validateEndpoint(endpoint);
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const now = options.now ?? (() => performance.now());
  const timeoutMs = endpoint.timeoutMs ?? 5000;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  const started = now();

  try {
    const response = await fetchImpl(endpoint.url, {
      method: endpoint.method ?? "GET",
      redirect: "follow",
      signal: controller.signal,
      headers: { "user-agent": "api-pulse/1.0" },
    });
    const latencyMs = Math.max(0, Math.round(now() - started));
    // Only response headers are needed. Release the unused body without
    // waiting for cleanup or changing the status/latency result on failure.
    try {
      Promise.resolve(response.body?.cancel()).catch(() => {});
    } catch {
      // Custom fetch implementations may throw synchronously during cleanup.
    }
    const expected = normalizedStatuses(endpoint.expectedStatus);
    const accepted = expected ? expected.includes(response.status) : response.status >= 200 && response.status < 400;
    const slow = accepted && endpoint.maxLatencyMs !== undefined && latencyMs > endpoint.maxLatencyMs;
    return {
      name: endpoint.name,
      url: endpoint.url,
      status: accepted ? (slow ? "degraded" : "up") : "down",
      httpStatus: response.status,
      latencyMs,
      detail: accepted ? (slow ? `exceeded ${endpoint.maxLatencyMs} ms target` : "response accepted") : "unexpected HTTP status",
    };
  } catch (error) {
    return {
      name: endpoint.name,
      url: endpoint.url,
      status: "down",
      httpStatus: null,
      latencyMs: Math.max(0, Math.round(now() - started)),
      detail: error?.name === "AbortError" ? `timed out after ${timeoutMs} ms` : "request failed",
    };
  } finally {
    clearTimeout(timeout);
  }
}

export async function checkAll(endpoints, options = {}) {
  if (!Array.isArray(endpoints) || !endpoints.length) throw new TypeError("config.endpoints must be a non-empty array");
  const concurrency = options.concurrency ?? 4;
  if (!Number.isInteger(concurrency) || concurrency < 1) throw new TypeError("concurrency must be a positive integer");

  const results = new Array(endpoints.length);
  let cursor = 0;
  async function worker() {
    while (cursor < endpoints.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await checkEndpoint(endpoints[index], options);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, endpoints.length) }, worker));
  return results;
}

export function summarize(results) {
  const counts = { up: 0, degraded: 0, down: 0 };
  for (const result of results) counts[result.status] += 1;
  return { total: results.length, ...counts, healthy: counts.down === 0 };
}
