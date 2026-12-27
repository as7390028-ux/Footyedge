import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { createNextServerHelpers } from "@appwrite.io/react/server/next";
import { ROLE_LABELS } from "@/lib/appwrite/tablesdb";

export const metadata: Metadata = {
  title: "Football statistics workspace",
  description: "Private 2026/27 football scores, fixtures, results and team analytics.",
  robots: { index: false, follow: false, noarchive: true }
};

export default async function PrivateLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const endpoint = process.env.NEXT_PUBLIC_APPWRITE_ENDPOINT;
  const projectId = process.env.NEXT_PUBLIC_APPWRITE_PROJECT_ID;

  if (!endpoint || !projectId || !process.env.APPWRITE_API_KEY) redirect("/login");

  const user = await (async () => {
    try {
      const helpers = createNextServerHelpers({ endpoint, projectId });
      return await helpers.getLoggedInUser();
    } catch {
      return null;
    }
  })();

  if (!user) redirect("/login");

  const labels: string[] = Array.isArray(user.labels) ? user.labels : [];
  const hasApprovedRole = Object.values(ROLE_LABELS).some(label => labels.includes(label));
  if (!hasApprovedRole) redirect("/access-pending");

  return <>{children}</>;
}