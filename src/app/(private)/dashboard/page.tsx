import { Activity, CalendarDays, ChartNoAxesCombined, ShieldCheck } from "lucide-react";

const modules = [
  { title: "Live & fixtures", description: "Live scores, upcoming fixtures and completed matches.", icon: Activity },
  { title: "Competitions", description: "The approved 2026/27 competition set only.", icon: CalendarDays },
  { title: "Match intelligence", description: "Detailed team, player, event and shot-level analysis.", icon: ChartNoAxesCombined },
  { title: "Private workspace", description: "Invitation-only access with role-based permissions.", icon: ShieldCheck }
];

export default function DashboardPage() {
  return (
    <main className="min-h-screen bg-[#080808] px-5 py-8 text-white md:px-10">
      <header className="flex items-center justify-between border-b border-white/10 pb-6">
        <div>
          <p className="text-xs font-semibold tracking-[0.22em] text-neutral-500">FOOTBALL LAB</p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight">Intelligence dashboard</h1>
        </div>
        <span className="rounded-full border border-white/15 px-3 py-1.5 text-[10px] tracking-wider text-neutral-400">2026/27 SEASON</span>
      </header>
      <section className="mt-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {modules.map(({ title, description, icon: Icon }) => (
          <article key={title} className="rounded-xl border border-white/10 bg-[#121212] p-5">
            <Icon size={20} className="text-neutral-300" />
            <h2 className="mt-5 text-sm font-semibold">{title}</h2>
            <p className="mt-2 text-xs leading-5 text-neutral-500">{description}</p>
          </article>
        ))}
      </section>
      <p className="mt-8 text-xs text-neutral-600">Dashboard foundation — live data modules will appear after Appwrite project configuration and PitchAPI mapping.</p>
    </main>
  );
}
