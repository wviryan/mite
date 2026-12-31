import { mount } from "svelte";
import App from "./App.svelte";
import "./lib/fonts/fonts.css";

// The terminal and editor measure character cells when they are created, so the font loads first. A font that
// fails to load leaves the fallback; the app still starts.
Promise.allSettled(["400", "700"].map((weight) => document.fonts.load(`${weight} 13px "JetBrains Mono"`))).then(() =>
  mount(App, { target: document.getElementById("app")! }),
);
