/**
 * Wrap a store URL in the store's affiliate template, if it has one.
 * Template example: "https://linksredirect.com/?cid=123&source=linkkit&url={url}".
 */
export function buildOutboundUrl(productUrl: string, affiliateTemplate: string | null | undefined): string {
  if (!affiliateTemplate || !affiliateTemplate.includes("{url}")) return productUrl;
  return affiliateTemplate.replace("{url}", encodeURIComponent(productUrl));
}

/**
 * Tracking redirect for a notification; the web app logs the click then forwards to the store.
 * `sig` comes from notificationLinkSig in "@aagaya/shared/signing". It is a path suffix rather than a
 * query param because WhatsApp URL buttons only accept one dynamic suffix ("<id>.<sig>").
 */
export const notificationRedirectPath = (notificationId: number, sig: string) => `/r/n/${notificationId}.${sig}`;
/** Tracking redirect for a product link shown in the dashboard / product page. */
export const productRedirectPath = (productId: number, source: "dashboard" | "product_page" | "landing") =>
  `/r/p/${productId}?s=${source}`;
