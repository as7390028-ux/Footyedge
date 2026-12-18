import { LockKeyhole, ShieldCheck } from "lucide-react";

export default function LoginPage() {
  return (
    <main className="flex min-h-screen items-center justify-center px-5 py-12">
      <section className="w-full max-w-md">
        <div className="mb-10 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/20 bg-white text-black">
            <span className="text-lg font-black">FL</span>
          </div>
          <div>
            <p className="text-sm font-semibold tracking-[0.2em]">FOOTBALL LAB</p>
            <p className="mt-1 text-xs text-neutral-500">FOOTBALL INTELLIGENCE</p>
          </div>
        </div>
        <div className="rounded-2xl border border-white/10 bg-[#121212] p-7 shadow-2xl">
          <div className="mb-6 flex h-12 w-12 items-center justify-center rounded-full border border-white/10 bg-white/5">
            <LockKeyhole size={21} />
          </div>
          <p className="mb-2 text-xs font-semibold tracking-[0.18em] text-neutral-500">INVITATION ONLY</p>
          <h1 className="text-2xl font-semibold tracking-tight">Private access</h1>
          <p className="mt-3 text-sm leading-6 text-neutral-400">
            Football Lab is a private platform. Access is limited to people invited and approved by the owner.
          </p>
          <div className="mt-7 flex items-start gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-4">
            <ShieldCheck className="mt-0.5 shrink-0 text-neutral-300" size={18} />
            <p className="text-xs leading-5 text-neutral-400">
              Secure sign-in is being configured. No public registration is available, and private areas remain locked until authentication is enabled.
            </p>
          </div>
        </div>
        <p className="mt-6 text-center text-[11px] tracking-wide text-neutral-600">2026/27 SEASON · PRIVATE WORKSPACE</p>
      </section>
    </main>
  );
}