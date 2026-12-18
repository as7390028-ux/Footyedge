import type { Metadata } from "next";
import { createNextServerHelpers } from "@appwrite.io/react/server/next";
import { Providers } from "./providers";
import "./globals.css";

export const metadata: Metadata = {
  title: "Football Lab",
  description: "Private football intelligence and analytics platform.",
  robots: { index: false, follow: false, noarchive: true }
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  let session: string | null = null;
  const endpoint = process.env.NEXT_PUBLIC_APPWRITE_ENDPOINT;
  const projectId = process.env.NEXT_PUBLIC_APPWRITE_PROJECT_ID;

  if (endpoint && projectId) {
    const helpers = createNextServerHelpers({ endpoint, projectId });
    session = (await helpers.readSessionCookie()) ?? null;
  }

  return <html lang="en"><body><Providers session={session}>{children}</Providers></body></html>;
}