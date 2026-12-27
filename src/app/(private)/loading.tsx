export default function PrivateLoading() {
  return (
    <main className="min-h-screen bg-[#080808] px-4 py-6 text-white sm:px-6">
      <div className="mx-auto max-w-7xl">
        <div className="flex items-center justify-between border-b border-white/10 pb-5">
          <div>
            <p className="text-xs font-semibold tracking-[0.2em] text-neutral-500">FOOTYEDGE</p>
            <p className="mt-2 text-sm text-neutral-400">2026/27 football statistics</p>
          </div>
          <div className="h-9 w-24 animate-pulse rounded-lg bg-white/10" aria-hidden="true" />
        </div>
        <section className="mt-8" role="status" aria-live="polite" aria-label="Loading dashboard">
          <div className="h-7 w-48 animate-pulse rounded bg-white/10" aria-hidden="true" />
          <p className="mt-4 text-sm text-neutral-400">Loading your football workspace…</p>
          <div className="mt-7 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {Array.from({ length: 4 }, (_, index) => <div key={index} className="h-28 animate-pulse rounded-xl border border-white/10 bg-white/[0.03]" aria-hidden="true" />)}
          </div>
          <div className="mt-6 h-64 animate-pulse rounded-xl border border-white/10 bg-white/[0.03]" aria-hidden="true" />
        </section>
      </div>
    </main>
  );
}
