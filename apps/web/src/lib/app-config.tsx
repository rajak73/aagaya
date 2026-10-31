"use client";

import { createContext, useContext } from "react";
import type { LaunchMode } from "./contracts";

/** Server-decided flags the client UI needs (computed per request in the root layout). */
export interface AppConfig {
  /** Dev conveniences (outbox links, dev codes) are available on this server. */
  devTools: boolean;
  /** "waitlist" until launch: the waitlist is the main CTA and real stores are admin-only. */
  launchMode: LaunchMode;
  /** Size of the "Founding" cohort (WAITLIST_GOAL). */
  waitlistGoal: number;
}

const AppConfigContext = createContext<AppConfig>({ devTools: false, launchMode: "waitlist", waitlistGoal: 100 });

export const AppConfigProvider = AppConfigContext.Provider;

export const useAppConfig = () => useContext(AppConfigContext);
export const useDevTools = () => useContext(AppConfigContext).devTools;
/** True while pre-launch (LAUNCH_MODE=waitlist). */
export const useWaitlistMode = () => useContext(AppConfigContext).launchMode === "waitlist";
