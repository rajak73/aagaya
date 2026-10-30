import { describe, expect, it } from "vitest";
import { formatDate, formatDateTime, formatTime, safeNext } from "@/lib/utils";

describe("safeNext", () => {
  it.each([
    // [input, expected]
    ["/dashboard", "/dashboard"],
    ["/dashboard/settings?email=verified#push", "/dashboard/settings?email=verified#push"],
    ["/p/12", "/p/12"],
    ["/track?url=https%3A%2F%2Fwww.myntra.com%2F123", "/track?url=https%3A%2F%2Fwww.myntra.com%2F123"],
    ["/a/../admin", "/admin"],
    ["/%2F%2Fevil.example", "/%2F%2Fevil.example"], // stays a path on our origin
    // falls back
    [undefined, "/dashboard"],
    [null, "/dashboard"],
    ["", "/dashboard"],
    ["dashboard", "/dashboard"],
    ["https://evil.example", "/dashboard"],
    ["//evil.example", "/dashboard"],
    ["///evil.example", "/dashboard"],
    ["/\\evil.example", "/dashboard"],
    ["/\\/evil.example", "/dashboard"],
    ["\\\\evil.example", "/dashboard"],
    ["/\t/evil.example", "/dashboard"], // what ?next=/%09/evil.example decodes to
    ["/\n/evil.example", "/dashboard"], // %0a
    ["/\r\n/evil.example", "/dashboard"], // %0d%0a
    ["/\u0000/evil.example", "/dashboard"],
    ["/\u007f", "/dashboard"],
    [" /evil", "/dashboard"],
    ["javascript:alert(1)", "/dashboard"],
    ["/" + "a".repeat(2001), "/dashboard"],
  ] as [string | null | undefined, string][])("%j -> %s", (input, expected) => {
    expect(safeNext(input)).toBe(expected);
  });

  it("takes the first of repeated params and honours a custom fallback", () => {
    expect(safeNext(["/admin", "//evil.example"])).toBe("/admin");
    expect(safeNext(["//evil.example", "/admin"], "/")).toBe("/");
  });
});

describe("date formatting is pinned to IST (server and browser agree)", () => {
  it("formats in Asia/Kolkata whatever the process timezone", () => {
    // 2026-10-30T20:15:00Z is 31 Oct, 1:45 am in India
    const iso = "2026-10-30T20:15:00.000Z";
    expect(formatDate(iso)).toBe("31 Oct");
    expect(formatTime(iso)).toMatch(/^1:45\s?am$/i);
    expect(formatDateTime(iso)).toMatch(/^31 Oct,? 1:45\s?am$/i);
  });
});
