import { redirect } from "next/navigation";
import { createNextServerHelpers } from "@appwrite.io/react/server/next";

export default async function PrivateLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const endpoint = process.env.NEXT_PUBLIC_APPWRITE_ENDPOINT;
  const projectId = process.env.NEXT_PUBLIC_APPWRITE_PROJECT_ID;

  if (!endpoint || !projectId || !process.env.APPWRITE_API_KEY) redirect("/login");

  const helpers = createNextServerHelpers({ endpoint, projectId });
  const user = await helpers.getLoggedInUser();
  if (!user) redirect("/login");

  return <>{children}</>;
}
