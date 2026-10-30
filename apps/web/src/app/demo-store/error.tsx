"use client";

import { ErrorView } from "@/components/states/error-view";

export default function DemoStoreError({ error, retry }: { error: unknown; retry: () => void }) {
  return <ErrorView error={error} retry={retry} />;
}
