import test from "node:test";
import assert from "node:assert/strict";
import { checkAll, checkEndpoint, summarize, validateEndpoint } from "../src/check.js";

const endpoint = { name: "Users API", url: "https://example.test/users" };

test("marks an accepted response as up", async () => {
  const times = [100, 142];
  const result = await checkEndpoint(endpoint, {
    fetchImpl: async () => ({ status: 204 }),
    now: () => times.shift(),
  });
  assert.equal(result.status, "up");
  assert.equal(result.latencyMs, 42);
});

test("marks a slow accepted response as degraded", async () => {
  const times = [0, 251];
  const result = await checkEndpoint({ ...endpoint, maxLatencyMs: 200 }, {
    fetchImpl: async () => ({ status: 200 }),
    now: () => times.shift(),
  });
  assert.equal(result.status, "degraded");
  assert.match(result.detail, /200 ms/);
});

test("supports explicit expected status codes", async () => {
  const result = await checkEndpoint({ ...endpoint, expectedStatus: 401 }, {
    fetchImpl: async () => ({ status: 401 }),
    now: () => 0,
  });
  assert.equal(result.status, "up");
});

test("preserves configuration order with concurrent checks", async () => {
  const endpoints = ["first", "second", "third"].map((name) => ({ name, url: `https://${name}.test` }));
  const results = await checkAll(endpoints, {
    concurrency: 2,
    fetchImpl: async (url) => {
      if (url.includes("first")) await new Promise((resolve) => setTimeout(resolve, 5));
      return { status: 200 };
    },
  });
  assert.deepEqual(results.map((result) => result.name), ["first", "second", "third"]);
  assert.deepEqual(summarize(results), { total: 3, up: 3, degraded: 0, down: 0, healthy: true });
});

test("rejects unsafe endpoint protocols", () => {
  assert.throws(() => validateEndpoint({ name: "Local file", url: "file:///tmp/test" }), /http or https/);
});

test("cancels unused response bodies regardless of status", async () => {
  for (const [httpStatus, expectedStatus, expectedResult] of [
    [200, undefined, "up"],
    [503, undefined, "down"],
    [401, 401, "up"],
  ]) {
    let cancellations = 0;
    let clock = 100;
    const result = await checkEndpoint({ ...endpoint, expectedStatus }, {
      fetchImpl: async () => {
        clock = 117;
        return {
          status: httpStatus,
          body: {
            cancel() {
              cancellations += 1;
              clock = 900;
              return Promise.resolve();
            },
          },
        };
      },
      now: () => clock,
    });
    assert.equal(cancellations, 1, `HTTP ${httpStatus}`);
    assert.equal(result.httpStatus, httpStatus);
    assert.equal(result.status, expectedResult);
    assert.equal(result.latencyMs, 17);
  }
});

test("does not wait for response body cancellation", { timeout: 1000 }, async () => {
  let cancellations = 0;
  const times = [0, 25];
  const result = await checkEndpoint({ ...endpoint, maxLatencyMs: 20 }, {
    fetchImpl: async () => ({
      status: 200,
      body: { cancel() { cancellations += 1; return new Promise(() => {}); } },
    }),
    now: () => times.shift(),
  });
  assert.equal(cancellations, 1);
  assert.equal(result.status, "degraded");
  assert.equal(result.latencyMs, 25);
});

test("keeps the header result when cancellation throws or rejects", async () => {
  for (const cancel of [
    () => { throw new Error("locked stream"); },
    () => Promise.reject(new Error("cancel failed")),
  ]) {
    let cancellations = 0;
    const result = await checkEndpoint(endpoint, {
      fetchImpl: async () => ({
        status: 200,
        body: { cancel() { cancellations += 1; return cancel(); } },
      }),
      now: () => 0,
    });
    assert.equal(cancellations, 1);
    assert.equal(result.status, "up");
    assert.equal(result.httpStatus, 200);
    assert.equal(result.latencyMs, 0);
  }
  // Allow any unhandled rejection to surface to node:test.
  await new Promise((resolve) => setImmediate(resolve));
});

test("supports HEAD responses and status-only injected responses", async () => {
  const head = await checkEndpoint({ ...endpoint, method: "HEAD" }, {
    fetchImpl: async (_url, options) => {
      assert.equal(options.method, "HEAD");
      return { status: 204, body: null };
    },
    now: () => 0,
  });
  assert.equal(head.status, "up");
  assert.equal(head.httpStatus, 204);
  const legacy = await checkEndpoint(endpoint, {
    fetchImpl: async () => ({ status: 200 }),
    now: () => 0,
  });
  assert.equal(legacy.status, "up");
});

test("still aborts when response headers time out", async () => {
  const result = await checkEndpoint({ ...endpoint, timeoutMs: 20 }, {
    fetchImpl: async (_url, { signal }) => new Promise((_, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason), { once: true });
    }),
  });
  assert.equal(result.status, "down");
  assert.equal(result.httpStatus, null);
  assert.equal(result.detail, "timed out after 20 ms");
});
