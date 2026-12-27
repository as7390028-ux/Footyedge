import type { Metadata } from "next";
import Link from "next/link";
import { ShieldAlert } from "lucide-react";

export const metadata: Metadata = {
  title: "Access review",
  description: "Your Footyedge account is awaiting workspace approval.",
  robots: { index: false, follow: false }
};

export default function AccessPendingPage() {
  return (
    <main className="flex min-h-screen items-center justify-center px-5">
      <section className="w-full max-w-md rounded-2xl border border-white/10 bg-[#121212] p-8">
        <ShieldAlert size={28} className="mb-5 text-neutral-300" />
        <p className="text-xs tracking-[0.18em] text-neutral-500">ACCESS REVIEW</p>
        <h1 className="mt-2 text-2xl font-semibold">Approval required</h1>
        <p className="mt-3 text-sm leading-6 text-neutral-400">Your account is signed in, but it has not been approved for Footyedge. Contact the platform owner to request access.</p>
        <Link href="/login" className="mt-7 inline-block text-sm text-white underline underline-offset-4">Return to sign in</Link>
      </section>
    </main>
  );
}
