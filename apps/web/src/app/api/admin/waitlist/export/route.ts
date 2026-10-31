import { getDb } from "@aagaya/db";
import { route } from "@/server/http";
import { requireAdmin } from "@/server/session";
import { exportWaitlistCsv } from "@/server/waitlist";

/** Every entry with full phone numbers, as a CSV download (admin only). */
export const GET = route(async (req) => {
  await requireAdmin(req);
  const csv = await exportWaitlistCsv(getDb());
  const date = new Date().toISOString().slice(0, 10);
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="aagaya-waitlist-${date}.csv"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
