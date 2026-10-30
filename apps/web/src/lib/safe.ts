import { unstable_rethrow } from "next/navigation";

/**
 * Server-component helper: run a data call, fall back instead of crashing the page if the
 * backend isn't ready (DB down, table missing…). Next.js control-flow errors are re-thrown.
 */
export async function safely<T>(label: string, fn: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    unstable_rethrow(err);
    console.error(`[web] ${label} failed`, err);
    return fallback;
  }
}
