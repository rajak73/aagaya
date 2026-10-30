"use client";

const COLORS = ["#c6ff3d", "#121210", "#ff5a36", "#fffdf7", "#2aabee"];

/** Brand confetti burst. No-op when the user prefers reduced motion. */
export async function celebrate(origin: { x: number; y: number } = { x: 0.5, y: 0.35 }) {
  if (typeof window === "undefined") return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const confetti = (await import("canvas-confetti")).default;
  const base = { origin, colors: COLORS, disableForReducedMotion: true, zIndex: 80 };
  confetti({ ...base, particleCount: 90, spread: 75, startVelocity: 42, scalar: 1.05 });
  setTimeout(() => confetti({ ...base, particleCount: 50, spread: 110, startVelocity: 30, decay: 0.92, scalar: 0.9 }), 180);
  setTimeout(
    () =>
      confetti({
        ...base,
        particleCount: 30,
        spread: 60,
        startVelocity: 50,
        shapes: ["square"],
        scalar: 1.3,
        origin: { x: origin.x, y: origin.y + 0.05 },
      }),
    320,
  );
}
