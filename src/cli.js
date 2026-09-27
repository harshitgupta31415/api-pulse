#!/usr/bin/env node

import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import process from "node:process";
import { checkAll, summarize } from "./check.js";

function usage() {
  return "Usage: api-pulse [--config pulse.config.json] [--json] [--output report.json] [--concurrency 4] [--strict-latency]";
}

export function parseArgs(argv) {
  const args = { config: "pulse.config.json", json: false, output: null, concurrency: 4, strictLatency: false };
  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (value === "--config") args.config = argv[++index];
    else if (value === "--output") args.output = argv[++index];
    else if (value === "--concurrency") args.concurrency = Number(argv[++index]);
    else if (value === "--json") args.json = true;
    else if (value === "--strict-latency") args.strictLatency = true;
    else if (value === "--help" || value === "-h") args.help = true;
    else throw new Error(`Unknown argument: ${value}`);
  }
  if (!Number.isInteger(args.concurrency) || args.concurrency < 1) throw new Error("--concurrency must be a positive integer");
  return args;
}

function textReport(results, summary) {
  const symbols = { up: "UP", degraded: "SLOW", down: "DOWN" };
  const lines = results.map((result) => {
    const status = symbols[result.status].padEnd(4);
    const code = result.httpStatus ?? "---";
    return `${status} ${String(code).padEnd(3)} ${String(result.latencyMs).padStart(5)} ms  ${result.name} — ${result.detail}`;
  });
  lines.push("", `${summary.up} up · ${summary.degraded} degraded · ${summary.down} down`);
  return lines.join("\n");
}

export async function main(argv = process.argv.slice(2)) {
  let args;
  try { args = parseArgs(argv); } catch (error) {
    console.error(error.message);
    console.error(usage());
    return 2;
  }
  if (args.help) {
    console.log(usage());
    return 0;
  }

  try {
    const config = JSON.parse(await readFile(args.config, "utf8"));
    const results = await checkAll(config.endpoints, { concurrency: args.concurrency });
    const summary = summarize(results);
    const report = args.json || args.output
      ? JSON.stringify({ checkedAt: new Date().toISOString(), summary, results }, null, 2)
      : textReport(results, summary);
    if (args.output) {
      await writeFile(args.output, `${report}\n`, "utf8");
      console.log(`Wrote report to ${args.output}`);
    } else {
      console.log(report);
    }
    const latencyFailure = args.strictLatency && summary.degraded > 0;
    return summary.down > 0 || latencyFailure ? 1 : 0;
  } catch (error) {
    console.error(`api-pulse: ${error.message}`);
    return 2;
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  process.exitCode = await main();
}
