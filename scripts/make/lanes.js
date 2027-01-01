// Runs the Makefile steps given as lanes: lanes side by side, the comma-separated steps of one in order, and a failed
// step ends its lane. Each step gets a header from its `##` line; with several lanes its output is held back and
// printed as one block.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";

const lanes = process.argv.slice(2).map((lane) => lane.split(","));
const makefile = readFileSync("Makefile", "utf8");
const name = (step) => step.replace(".", " ");
const header = (step) => `==> ${name(step)}: ${makefile.match(new RegExp(`^${step}:.*## (.*)$`, "m"))[1]}`;
const together = lanes.length > 1;

const run = (step) =>
  new Promise((resolve) => {
    const output = [];
    if (!together) console.log(header(step));
    const child = spawn("make", ["-s", "--no-print-directory", step], { stdio: together ? "pipe" : "inherit" });
    child.stdout?.on("data", (data) => output.push(data));
    child.stderr?.on("data", (data) => output.push(data));
    child.on("close", (code) => {
      if (together) {
        console.log(header(step));
        process.stdout.write(Buffer.concat(output));
      }
      if (code !== 0) console.log(`==> ${name(step)} FAILED`);
      resolve(code === 0);
    });
  });

await Promise.all(
  lanes.map(async (steps) => {
    for (const step of steps) {
      if (!(await run(step))) {
        process.exitCode = 1;
        break;
      }
    }
  }),
);
