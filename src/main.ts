import { mount } from "svelte";
import App from "./App.svelte";
import "./lib/fonts/fonts.css";
import "./lib/ui/tabs.css";
import "./lib/ui/popup.css";
import "./lib/ui/find.css";

// The terminal and editor measure character cells when they are created, so the bundled fonts load first; settings
// may pick either one. A font that fails to load leaves the fallback; the app still starts.
const bundled = ["JetBrains Mono", "Lilex"].flatMap((font) => [`13px "${font}"`, `bold 13px "${font}"`]);

Promise.allSettled(bundled.map((font) => document.fonts.load(font))).then(() =>
  mount(App, { target: document.getElementById("app")! }),
);
