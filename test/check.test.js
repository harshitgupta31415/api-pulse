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
