/**
 * Tiny typed client for the AaGaya web API (see ./contracts.ts).
 * Every non-2xx response is turned into an `ApiClientError` carrying the contract's error code,
 * so UI code can `switch (err.code)` for friendly copy.
 */
import type {
  AdminStatsDTO,
  AdminWaitlistDTO,
  JoinWaitlistBody,
  JoinWaitlistResponse,
  WaitlistMeDTO,
  WaitlistStatsDTO,
  WaitlistSurveyBody,
  ApiError,
  ApiErrorCode,
  ChannelStatusDTO,
  CreateWatchesBody,
  DemoProductDTO,
  DemoUpdateBody,
  MarkReadBody,
  NotificationsPageDTO,
  OtpRequestResponse,
  OutboxItemDTO,
  ProductDTO,
  ProductPageDTO,
  PublicStatsDTO,
  PushSubscribeBody,
  StoreDTO,
  EmailVerifyResponse,
  UpdateMeBody,
  UpdateMeResponse,
  UpdateWatchBody,
  UserDTO,
  WatchDTO,
} from "./contracts";

/** Contract codes plus two client-side ones: the request never got an answer / answer wasn't JSON. */
export type ClientErrorCode = ApiErrorCode | "NETWORK" | "BAD_RESPONSE";

export class ApiClientError extends Error {
  readonly code: ClientErrorCode;
  readonly status: number;
  /** From Retry-After on 429/503, when the server sent one. */
  readonly retryAfterSec: number | null;
  constructor(code: ClientErrorCode, message: string, status: number, retryAfterSec: number | null = null) {
    super(message);
    this.name = "ApiClientError";
    this.code = code;
    this.status = status;
    this.retryAfterSec = retryAfterSec;
  }
}

export function isApiError(err: unknown, ...codes: ClientErrorCode[]): err is ApiClientError {
  return err instanceof ApiClientError && (codes.length === 0 || codes.includes(err.code));
}

const STATUS_FALLBACK: Record<number, ApiErrorCode> = {
  400: "BAD_REQUEST",
  401: "UNAUTHORIZED",
  403: "FORBIDDEN",
  404: "NOT_FOUND",
  429: "RATE_LIMITED",
  502: "UPSTREAM_ERROR",
  503: "STORE_BLOCKED",
};

type Method = "GET" | "POST" | "PATCH" | "DELETE";

export async function request<T>(
  path: string,
  opts: { method?: Method; body?: unknown; signal?: AbortSignal } = {},
): Promise<T> {
  const { method = "GET", body, signal } = opts;
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      signal,
      credentials: "same-origin",
      cache: "no-store",
      headers: body === undefined ? { accept: "application/json" } : { "content-type": "application/json", accept: "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    throw new ApiClientError("NETWORK", "Can't reach AaGaya right now. Check your connection.", 0);
  }

  const text = await res.text();
  let json: unknown = null;
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
  }

  if (!res.ok) {
    const apiErr = (json as Partial<ApiError> | null)?.error;
    const retryAfter = Number(res.headers.get("retry-after"));
    const retryAfterSec = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : null;
    if (apiErr && typeof apiErr.code === "string") {
      throw new ApiClientError(apiErr.code, apiErr.message || "Something went wrong", res.status, retryAfterSec);
    }
    const code = STATUS_FALLBACK[res.status] ?? (res.status >= 500 ? "INTERNAL" : "BAD_RESPONSE");
    throw new ApiClientError(code, `Request failed (${res.status})`, res.status);
  }
  if (json === null && text) {
    throw new ApiClientError("BAD_RESPONSE", "Unexpected response from server", res.status);
  }
  return json as T;
}

/** SWR fetcher: keys are API paths. */
export const fetcher = <T>(path: string) => request<T>(path);

const enc = encodeURIComponent;

export const api = {
  // public
  stores: () => request<{ stores: StoreDTO[] }>("/api/stores"),
  publicStats: () => request<PublicStatsDTO>("/api/stats/public"),
  channels: () => request<ChannelStatusDTO>("/api/channels"),
  resolve: (url: string, signal?: AbortSignal) =>
    request<{ product: ProductDTO }>("/api/products/resolve", { method: "POST", body: { url }, signal }),
  productPage: (id: number) => request<ProductPageDTO>(`/api/products/${id}`),

  // auth
  requestOtp: (phone: string) => request<OtpRequestResponse>("/api/auth/otp/request", { method: "POST", body: { phone } }),
  verifyOtp: (phone: string, code: string) =>
    request<{ user: UserDTO }>("/api/auth/otp/verify", { method: "POST", body: { phone, code } }),
  logout: () => request<{ ok: true }>("/api/auth/logout", { method: "POST" }),
  /** Guest session for the demo store (no OTP). */
  guest: () => request<{ user: UserDTO }>("/api/auth/guest", { method: "POST" }),
  /** Deletes the account and all its data. */
  deleteMe: () => request<{ ok: true }>("/api/me", { method: "DELETE" }),
  me: () => request<{ user: UserDTO | null }>("/api/me"),
  updateMe: (body: UpdateMeBody) => request<UpdateMeResponse>("/api/me", { method: "PATCH", body }),
  sendEmailVerification: () => request<EmailVerifyResponse>("/api/me/email/verify", { method: "POST" }),

  // watches
  watches: () => request<{ watches: WatchDTO[] }>("/api/watches"),
  createWatches: (body: CreateWatchesBody) => request<{ watches: WatchDTO[] }>("/api/watches", { method: "POST", body }),
  updateWatch: (id: number, body: UpdateWatchBody) =>
    request<{ watch: WatchDTO }>(`/api/watches/${id}`, { method: "PATCH", body }),
  deleteWatch: (id: number) => request<{ ok: true }>(`/api/watches/${id}`, { method: "DELETE" }),

  // inbox
  notifications: (cursor?: number | null) =>
    request<NotificationsPageDTO>(`/api/notifications${cursor ? `?cursor=${cursor}` : ""}`),
  markRead: (body: MarkReadBody) =>
    request<{ ok: true; unreadCount: number }>("/api/notifications/read", { method: "POST", body }),

  // channels
  vapid: () => request<{ publicKey: string | null }>("/api/push/vapid"),
  pushSubscribe: (body: PushSubscribeBody) => request<{ ok: true }>("/api/push/subscribe", { method: "POST", body }),
  pushUnsubscribe: (endpoint: string) =>
    request<{ ok: true }>("/api/push/unsubscribe", { method: "POST", body: { endpoint } }),
  telegramLink: () => request<{ url: string }>("/api/telegram/link", { method: "POST" }),
  telegramUnlink: () => request<{ user: UserDTO }>("/api/telegram/unlink", { method: "POST" }),

  // demo store
  demoProducts: () => request<{ products: DemoProductDTO[] }>("/api/demo-store/products"),
  demoProduct: (id: string) => request<DemoProductDTO>(`/api/demo-store/products/${enc(id)}`),
  updateDemoProduct: (id: string, body: DemoUpdateBody) =>
    request<DemoProductDTO>(`/api/demo-store/products/${enc(id)}`, { method: "PATCH", body }),

  // waitlist (pre-launch)
  waitlistStats: () => request<WaitlistStatsDTO>("/api/waitlist/stats"),
  joinWaitlist: (body: JoinWaitlistBody) => request<JoinWaitlistResponse>("/api/waitlist", { method: "POST", body }),
  waitlistMe: () => request<{ entry: WaitlistMeDTO | null }>("/api/waitlist/me"),
  updateWaitlistMe: (body: WaitlistSurveyBody) =>
    request<{ entry: WaitlistMeDTO }>("/api/waitlist/me", { method: "PATCH", body }),
  /** Leave the waitlist (clears the cookie). */
  leaveWaitlist: () => request<{ ok: true }>("/api/waitlist/me", { method: "DELETE" }),

  // dev + admin
  outbox: () => request<{ items: OutboxItemDTO[] }>("/api/dev/outbox"),
  adminStats: () => request<AdminStatsDTO>("/api/admin/stats"),
  adminCheck: (productId: number) => request<{ ok: true }>(`/api/admin/products/${productId}/check`, { method: "POST" }),
  adminWaitlist: () => request<AdminWaitlistDTO>("/api/admin/waitlist"),
  adminWaitlistInvite: (id: number) => request<{ ok: true }>(`/api/admin/waitlist/${id}/invite`, { method: "POST" }),
};

/** SWR keys, so mutate() calls and hooks always agree. */
export const keys = {
  me: "/api/me",
  channels: "/api/channels",
  watches: "/api/watches",
  notifications: "/api/notifications",
  outbox: "/api/dev/outbox",
  adminStats: "/api/admin/stats",
  adminWaitlist: "/api/admin/waitlist",
  waitlistStats: "/api/waitlist/stats",
  waitlistMe: "/api/waitlist/me",
  demoProducts: "/api/demo-store/products",
  demoProduct: (id: string) => `/api/demo-store/products/${enc(id)}`,
  product: (id: number) => `/api/products/${id}`,
} as const;
