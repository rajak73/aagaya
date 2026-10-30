"use client";

import { createContext, useContext } from "react";

/** Server-decided flags the client UI needs (computed per request in the root layout). */
export interface AppConfig {
  /** Dev conveniences (outbox links, dev codes) are available on this server. */
  devTools: boolean;
}

const AppConfigContext = createContext<AppConfig>({ devTools: false });

export const AppConfigProvider = AppConfigContext.Provider;

export const useDevTools = () => useContext(AppConfigContext).devTools;
