/** JSON payload of a web push message. The worker sends it; public/sw.js in the web app renders it. */
export interface WebPushPayload {
  title: string;
  body: string;
  /** Absolute tracking URL (/r/n/:id) to open on click. */
  url: string;
  /** Product image (absolute URL). */
  image?: string;
  /** Same tag replaces an older notification for the same size instead of stacking. */
  tag?: string;
}
