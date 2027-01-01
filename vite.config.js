import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vite";
import { configDefaults } from "vitest/config";

const test = !!process.env.VITEST;

export default defineConfig({
  // Tests compile and run Svelte as for the browser, so effects run; the server build drops them.
  plugins: [svelte(test ? { dynamicCompileOptions: () => ({ generate: "client" }) } : {})],
  ssr: test ? { resolve: { conditions: ["browser"] }, noExternal: ["svelte"] } : undefined,
  // Keep Rust errors visible under `tauri dev`.
  clearScreen: false,
  // Must match devUrl in src-tauri/tauri.conf.json.
  server: {
    host: "127.0.0.1",
    port: 1420,
    strictPort: true,
    watch: { ignored: ["**/src-tauri/**"] },
  },
  // .local holds throwaway local files; .claude holds agent worktrees.
  test: {
    exclude: [...configDefaults.exclude, "**/.local/**", ".claude/**"],
    benchmark: { exclude: ["**/node_modules/**", "**/.local/**", ".claude/**"] },
  },
});
