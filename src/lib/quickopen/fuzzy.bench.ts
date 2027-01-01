import { test } from "vitest";
import { time } from "../bench";
import { rank } from "./fuzzy";

// As many paths as a clone of rust-lang/rust.
const paths = Array.from(
  { length: 65_000 },
  (_, i) => `crate${i % 70}/src/module_${i % 900}/${["main", "parser", "lib", "tests"][i % 4]}_${i}.rs`,
);

test("quick open", async (context) => {
  // A copy each run: `rank` remembers what matched in a list it has seen.
  await time(context, "quick open", () => rank("modpars", paths.slice()));
});
