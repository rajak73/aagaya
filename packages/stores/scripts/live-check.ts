/**
 * Fetch real listings and print what the adapters make of them.
 *
 *   pnpm --filter @aagaya/stores exec tsx scripts/live-check.ts <url or share text>... [options]
 *
 * Options:
 *   --proxy <url>     HTTP(S) proxy (default: $FETCH_PROXY_URL)
 *   --demo <url>      demo store base URL (default: $DEMO_STORE_BASE_URL)
 *   --timeout <ms>    per-request timeout (default 15000)
 *   --dump <dir>      save every raw response body to <dir> (handy for refreshing test fixtures)
 *
 * Be polite: this hits live stores. A handful of URLs, not loops.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { formatPaise } from "@aagaya/shared";
import { fetchProduct, resolveProductUrl, StoreFetchError, type FetchContext } from "../src/index";

const args = process.argv.slice(2);
const inputs: string[] = [];
const opts: Record<string, string> = {};
for (let i = 0; i < args.length; i++) {
  const a = args[i]!;
  if (a.startsWith("--")) opts[a.slice(2)] = args[++i] ?? "";
  else inputs.push(a);
}
if (!inputs.length) {
  console.error("usage: tsx scripts/live-check.ts <url>... [--proxy url] [--demo url] [--timeout ms] [--dump dir]");
  process.exit(2);
}

const ctx: FetchContext = {
  proxyUrl: opts.proxy || process.env.FETCH_PROXY_URL || undefined,
  demoStoreBaseUrl: opts.demo || process.env.DEMO_STORE_BASE_URL || undefined,
  timeoutMs: opts.timeout ? Number(opts.timeout) : undefined,
};
const pendingDumps: Promise<void>[] = [];
if (opts.dump) installDump(opts.dump);

let failures = 0;
for (const input of inputs) {
  console.log(`\n=== ${input}`);
  const started = Date.now();
  try {
    const parsed = await resolveProductUrl(input, ctx);
    if (!parsed) {
      console.log("  unsupported: no supported store link found");
      failures++;
      continue;
    }
    console.log(`  parsed   ${parsed.adapter}/${parsed.storeSlug} id=${parsed.externalId} -> ${parsed.canonicalUrl}`);
    const snap = await fetchProduct(parsed, ctx);
    const inStock = snap.variants.filter((v) => v.inStock);
    console.log(`  title    ${snap.title}${snap.brand ? ` (${snap.brand})` : ""}${snap.colorLabel ? ` [${snap.colorLabel}]` : ""}`);
    console.log(`  price    ${formatPaise(snap.pricePaise) || "-"}  mrp ${formatPaise(snap.mrpPaise) || "-"}`);
    console.log(`  image    ${snap.imageUrl ?? "-"}`);
    console.log(`  sizes    ${snap.variants.length} total, ${inStock.length} in stock  (${Date.now() - started} ms)`);
    for (const v of snap.variants) {
      const qty = v.stockQty == null ? "" : ` qty=${v.stockQty}`;
      const color = v.colorLabel ? ` ${v.colorLabel} /` : "";
      console.log(
        `    ${v.inStock ? "IN " : "OUT"} ${`${color} ${v.sizeLabel}`.trim().padEnd(24)} ${formatPaise(v.pricePaise).padStart(9)}${qty}  id=${v.externalId}`,
      );
    }
  } catch (err) {
    failures++;
    if (err instanceof StoreFetchError) {
      console.log(`  FAILED   ${err.kind}${err.httpStatus ? ` (HTTP ${err.httpStatus})` : ""}: ${err.message}  (${Date.now() - started} ms)`);
    } else {
      console.log(`  FAILED   ${err instanceof Error ? err.stack : String(err)}`);
    }
  }
}
await Promise.all(pendingDumps);
process.exit(failures ? 1 : 0);

function installDump(dir: string) {
  mkdirSync(dir, { recursive: true });
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const res = await original(input, init);
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const name = url.replace(/^https?:\/\//, "").replace(/[^a-z0-9._-]+/gi, "_").slice(0, 150);
    pendingDumps.push(
      res
        .clone()
        .text()
        .then((body) => writeFileSync(join(dir, `${name}.${res.status}.txt`), body))
        .catch(() => {}),
    );
    return res;
  };
}
