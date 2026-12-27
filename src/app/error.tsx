"use client";

import { useEffect } from "react";
import Link from "next/link";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error("Footyedge page error.", error);
  }, [error]);

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#080808] px-5 py-12 text-white">
      <section className="w-full max-w-lg rounded-2xl border border-white/10 bg-[#121212] p-8">
        <p className="text-xs font-semibold tracking-[0.22em] text-neutral-500">FOOTYEDGE · ERROR</p>
        <h1 className="mt-4 text-2xl font-semibold tracking-tight">Something went wrong</h1>
        <p className="mt-3 text-sm leading-6 text-neutral-400">The page could not be loaded. You can retry, or return to the dashboard.</p>
        {error.digest && <p className="mt-3 text-xs text-neutral-600">Reference: {error.digest}</p>}
        <div className="mt-7 flex flex-wrap gap-3">
          <button type="button" onClick={() => reset()} className="min-h-11 rounded-lg bg-white px-5 py-3 text-sm font-semibold text-black transition hover:bg-neutral-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white">Try again</button>
          <Link href="/dashboard" className="inline-flex min-h-11 items-center justify-center rounded-lg border border-white/15 px-5 py-3 text-sm font-semibold text-white transition hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white">Dashboard</Link>
        </div>
      </section>
    </main>
  );
}
