"use client";

export default function GlobalError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en">
      <body>
        <main className="flex min-h-screen items-center justify-center bg-[#080808] px-5 py-12 text-white">
          <section className="w-full max-w-lg rounded-2xl border border-white/10 bg-[#121212] p-8">
            <p className="text-xs font-semibold tracking-[0.22em] text-neutral-500">FOOTYEDGE · SYSTEM</p>
            <h1 className="mt-4 text-2xl font-semibold tracking-tight">Workspace temporarily unavailable</h1>
            <p className="mt-3 text-sm leading-6 text-neutral-400">A critical page error prevented the workspace from loading. You can retry the page.</p>
            <button type="button" onClick={() => reset()} className="mt-7 min-h-11 rounded-lg bg-white px-5 py-3 text-sm font-semibold text-black transition hover:bg-neutral-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white">Try again</button>
          </section>
        </main>
      </body>
    </html>
  );
}
