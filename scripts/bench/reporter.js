// Vitest reporter: writes what the *.bench.ts files timed to .local/bench/frontend.json.
import { mkdirSync, writeFileSync } from "node:fs";

export default class {
  onTestRunEnd(modules) {
    const results = modules.flatMap((module) => [...module.children.allTests()].map((test) => test.meta().result));
    mkdirSync(".local/bench", { recursive: true });
    writeFileSync(".local/bench/frontend.json", JSON.stringify(results.filter(Boolean), null, 2));
  }
}
