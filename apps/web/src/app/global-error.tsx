"use client";

/* Replaces the root layout when it crashes, so no fonts/globals: keep it self-contained. */
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en-IN">
      <body
        style={{
          margin: 0,
          minHeight: "100dvh",
          display: "grid",
          placeItems: "center",
          background: "#f4f1e8",
          color: "#121210",
          fontFamily: "system-ui, -apple-system, Segoe UI, Roboto, sans-serif",
          padding: 24,
          textAlign: "center",
        }}
      >
        <title>Something went wrong · AaGaya</title>
        <div>
          <p style={{ fontSize: 13, fontWeight: 600, letterSpacing: "0.12em", textTransform: "uppercase", color: "#5d5b53", margin: 0 }}>Something went wrong</p>
          <p style={{ fontSize: 40, fontWeight: 800, letterSpacing: "-0.03em", lineHeight: 1.05, margin: "10px 0 0" }}>Kuch toh gadbad hai</p>
          <p style={{ fontSize: 17, lineHeight: 1.55, color: "#5d5b53", maxWidth: 400, margin: "12px auto 28px" }}>
            AaGaya hit a snag loading. Your watches are safe — give it another go.
          </p>
          <button
            type="button"
            onClick={() => retry()}
            style={{
              font: "inherit",
              fontWeight: 600,
              fontSize: 16,
              height: 48,
              padding: "0 24px",
              borderRadius: 12,
              border: "2px solid #121210",
              background: "#c6ff3d",
              boxShadow: "0 3px 0 0 #121210",
              cursor: "pointer",
            }}
          >
            Try again
          </button>
        </div>
      </body>
    </html>
  );
}
