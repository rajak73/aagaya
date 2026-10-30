import { ProviderError, type FetchFn } from "./types";

export interface HttpResponse {
  status: number;
  ok: boolean;
  headers: Headers;
  /** Parsed JSON body, or null if the body wasn't JSON. */
  json: unknown;
  text: string;
}

/**
 * fetch + JSON with a timeout. Network failures and timeouts become transient ProviderErrors;
 * HTTP status handling is left to the caller, which knows the provider's error format.
 */
export async function requestJson(
  fetchFn: FetchFn,
  url: string,
  init: { method?: string; headers?: Record<string, string>; body?: unknown; timeoutMs?: number; signal?: AbortSignal },
): Promise<HttpResponse> {
  const timeout = AbortSignal.timeout(init.timeoutMs ?? 15_000);
  const signal = init.signal ? AbortSignal.any([init.signal, timeout]) : timeout;
  let res: Response;
  try {
    res = await fetchFn(url, {
      method: init.method ?? "POST",
      headers: { "content-type": "application/json", ...init.headers },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal,
    });
  } catch (err) {
    if (init.signal?.aborted) throw err;
    const reason = timeout.aborted ? "timed out" : (err as Error).message;
    throw new ProviderError(`request failed: ${reason}`, { permanent: false, code: "network", cause: err });
  }
  const text = await res.text().catch(() => "");
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { status: res.status, ok: res.ok, headers: res.headers, json, text };
}
