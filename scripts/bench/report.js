// Merges both sides' results into .local/bench/report.md, compared with this machine's baseline.json, which is
// which gets
// the benches it lacks, and all of this run's with --baseline. A run of one area only reports that one. Fails when a bench is over its limit.
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const read = (file) => {
  const path = `.local/bench/${file}`;
  return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : [];
};

const results = [...read("rust.json"), ...read("frontend.json")];
const baseline = read("baseline.json");
const over = results.filter((result) => result.limit_ms !== null && result.median_ms > result.limit_ms);

const ms = (value) => value.toFixed(value < 10 ? 2 : 0);
const rows = results.map((result) => {
  const before = baseline.find((other) => other.name === result.name)?.median_ms;
  const change = before ? `${(((result.median_ms - before) / before) * 100).toFixed(0)}%` : "-";
  const name = over.includes(result) ? `**${result.name} (over limit)**` : result.name;
  const limit = result.limit_ms ?? "-";
  return `| ${name} | ${ms(result.median_ms)} | ${limit} | ${before ? ms(before) : "-"} | ${change} |`;
});
const report = ["| bench | median ms | limit ms | baseline ms | change |", "| --- | --: | --: | --: | --: |", ...rows];
writeFileSync(".local/bench/report.md", `${report.join("\n")}\n`);
console.log(report.join("\n"));

const [winning, other] = process.argv.includes("--baseline") ? [results, baseline] : [baseline, results];
const added = other.filter((result) => !winning.some((kept) => kept.name === result.name));
writeFileSync(".local/bench/baseline.json", JSON.stringify([...winning, ...added], null, 2));
if (over.length) {
  console.error(`Over the limit: ${over.map((result) => result.name).join(", ")}`);
  process.exitCode = 1;
}
