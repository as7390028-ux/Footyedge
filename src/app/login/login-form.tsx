"use client";

import { useState } from "react";
import { useAuth } from "@appwrite.io/react";
import { useRouter } from "next/navigation";
import { LockKeyhole, ShieldCheck } from "lucide-react";

export function LoginForm() {
  const { signIn, error } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    signIn.emailPassword({
      email,
      password,
      onSuccess: () => {
        router.replace("/dashboard");
        router.refresh();
      }
    });
  }

  return (
    <main className="flex min-h-screen items-center justify-center px-5 py-12">
      <section className="w-full max-w-md">
        <div className="mb-10 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/20 bg-white text-black">
            <span className="text-lg font-black">FL</span>
          </div>
          <div>
            <p className="text-sm font-semibold tracking-[0.2em]">FOOTYEDGE</p>
            <p className="mt-1 text-xs text-neutral-500">MATCH INTELLIGENCE</p>
          </div>
        </div>
        <div className="rounded-2xl border border-white/10 bg-[#121212] p-7 shadow-2xl">
          <div className="mb-6 flex h-12 w-12 items-center justify-center rounded-full border border-white/10 bg-white/5">
            <LockKeyhole size={21} />
          </div>
          <p className="mb-2 text-xs font-semibold tracking-[0.18em] text-neutral-500">INVITATION ONLY</p>
          <h1 className="text-2xl font-semibold tracking-tight">Welcome back</h1>
          <p className="mt-3 text-sm leading-6 text-neutral-400">Sign in to your private football analytics workspace.</p>
          <form onSubmit={submit} className="mt-7 space-y-4">
            <label className="block text-xs text-neutral-400">
              Email address
              <input required type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} className="mt-2 w-full rounded-lg border border-white/10 bg-black px-3 py-3 text-sm text-white outline-none focus:border-white/50" />
            </label>
            <label className="block text-xs text-neutral-400">
              Password
              <input required type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} className="mt-2 w-full rounded-lg border border-white/10 bg-black px-3 py-3 text-sm text-white outline-none focus:border-white/50" />
            </label>
            {error && <p id="login-error" role="alert" aria-live="polite" className="text-sm text-neutral-300">Sign-in failed. Check your details or ask the owner to verify your access.</p>}
            <button type="submit" aria-busy={signIn.isPending} disabled={signIn.isPending} className="w-full rounded-lg bg-white px-4 py-3 text-sm font-semibold text-black transition hover:bg-neutral-200 disabled:cursor-not-allowed disabled:opacity-50">
              {signIn.isPending ? "Signing in…" : "Sign in"}
            </button>
          </form>
          <div className="mt-6 flex items-start gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-4">
            <ShieldCheck className="mt-0.5 shrink-0 text-neutral-300" size={18} />
            <p className="text-xs leading-5 text-neutral-400">There is no public registration. Access is limited to accounts approved by the workspace owner.</p>
          </div>
        </div>
        <p className="mt-6 text-center text-[11px] tracking-wide text-neutral-600">2026/27 SEASON · PRIVATE WORKSPACE</p>
      </section>
    </main>
  );
}
