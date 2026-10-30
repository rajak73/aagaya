/** Server-side: the public URL of a demo-store product (what a user would paste). */
export function demoProductUrl(id = "sunset-runner-2") {
  const base = process.env.DEMO_STORE_BASE_URL || process.env.APP_URL || "http://localhost:3000";
  return `${base.replace(/\/$/, "")}/demo-store/p/${id}`;
}
