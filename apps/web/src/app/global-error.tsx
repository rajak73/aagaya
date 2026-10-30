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
          <p style={{ fontSize: 56, fontWeight: 900, letterSpacing: "-0.02em", margin: 0, textTransform: "uppercase" }}>Aa gaya… error</p>
          <p style={{ fontSize: 18, opacity: 0.7, maxWidth: 420, margin: "12px auto 28px" }}>
            AaGaya hit a snag loading. Your watches are safe — give it another go.
          </p>
          <button
            type="button"
            onClick={() => retry()}
            style={{
              font: "inherit",
              fontWeight: 700,
              fontSize: 16,
              padding: "14px 24px",
              borderRadius: 16,
              border: "2px solid #121210",
              background: "#c6ff3d",
              boxShadow: "4px 4px 0 0 #121210",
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
