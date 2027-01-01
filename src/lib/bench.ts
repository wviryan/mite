// What the *.bench.ts files share: their limits and the timing. `make bench` runs them.
import type { TestContext } from "vitest";

/** What the median run of each bench may take, in ms. */
const limits = {
  "quick open": 50,
  "tree expand 2800 rows": 200,
  "gutter marks": 200,
  "gutter key": 50,
  "open 11 MB": 500,
  "2000 edits in 11 MB": 500,
  "500 deletes in 11 MB": 500,
};

export type BenchResult = { name: string; median_ms: number; limit_ms: number };

declare module "vitest" {
  interface TaskMeta {
    result?: BenchResult;
  }
}

/** Times `run` five times after a warm-up; scripts/bench/reporter.js collects the median. */
export async function time({ bench, task }: TestContext, name: keyof typeof limits, run: () => unknown) {
  const options = { iterations: 5, time: 0, warmupIterations: 1, warmupTime: 0 };
  const { latency } = await bench(name, run).run(options);
  task.meta.result = { name, median_ms: latency.p50, limit_ms: limits[name] };
}
