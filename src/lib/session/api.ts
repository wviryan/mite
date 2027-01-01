import { invoke } from "@tauri-apps/api/core";
import type { Session } from "./session.svelte";

/** The stored session; null when there is none. */
export const loadSession = (): Promise<Session | null> => invoke<Session | null>("load_session");

export const saveSession = (session: Session): Promise<void> => invoke<void>("save_session", { session });
