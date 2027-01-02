import { invoke } from "@tauri-apps/api/core";
import type { Session } from "./session.svelte";

/** The stored session; null when there is none. */
export const loadSession = () => invoke<Session | null>("load_session");

export const saveSession = (session: Session) => invoke<void>("save_session", { session });
