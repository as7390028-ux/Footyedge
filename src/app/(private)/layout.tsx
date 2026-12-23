import { redirect } from "next/navigation";
import { createNextServerHelpers } from "@appwrite.io/react/server/next";

const APPROVED_ROLE_LABELS = new Set([
  "football-lab-owner",
  "football-lab-admin",
  "football-lab-analyst",
  "football-lab-viewer",
  // Appwrite label input may accept only alphanumeric characters.
  "owner",
  "Owner",
  "admin",
  "analyst",
  "viewer"
]);

export default async function PrivateLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const endpoint = process.env.NEXT_PUBLIC_APPWRITE_ENDPOINT;
  const projectId = process.env.NEXT_PUBLIC_APPWRITE_PROJECT_ID;

  if (!endpoint || !projectId || !process.env.APPWRITE_API_KEY) redirect("/login");

  const helpers = createNextServerHelpers({ endpoint, projectId });
  const user = await helpers.getLoggedInUser();
  if (!user) redirect("/login");

  const labels: string[] = Array.isArray(user.labels) ? user.labels : [];
  if (!labels.some((label) => APPROVED_ROLE_LABELS.has(label))) redirect("/access-pending");

  return <>{children}</>;
}
