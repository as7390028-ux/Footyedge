import Link from "next/link";

export default function NotFound() {
  return (
    <main className="flex min-h-screen items-center justify-center bg-[#080808] px-5 py-12 text-white">
      <section className="w-full max-w-lg rounded-2xl border border-white/10 bg-[#121212] p-8 text-center">
        <p className="text-xs font-semibold tracking-[0.22em] text-neutral-500">FOOTYEDGE · 404</p>
        <h1 className="mt-4 text-3xl font-semibold tracking-tight">Page not found</h1>
        <p className="mt-3 text-sm leading-6 text-neutral-400">This page may have moved, or the address may be incorrect.</p>
        <Link href="/dashboard" className="mt-7 inline-flex min-h-11 items-center justify-center rounded-lg bg-white px-5 py-3 text-sm font-semibold text-black transition hover:bg-neutral-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white">
          Return to dashboard
        </Link>
      </section>
    </main>
  );
}
