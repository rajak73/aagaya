import Link from "next/link";

export default function DemoStoreNotFound() {
  return (
    <div className="mx-auto max-w-xl px-4 py-24 text-center">
      <p className="text-6xl" aria-hidden>
        👟
      </p>
      <h1 className="mt-4 text-3xl font-black tracking-tight">This product walked off</h1>
      <p className="mt-2 text-black/55">We couldn&apos;t find that item in the demo store.</p>
      <Link href="/demo-store" className="mt-6 inline-flex h-12 items-center rounded-full bg-black px-5 text-sm font-bold text-white">
        Back to the shop
      </Link>
    </div>
  );
}
