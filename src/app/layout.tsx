import type { Metadata, Viewport } from "next";
import { createNextServerHelpers } from "@appwrite.io/react/server/next";
import { Providers } from "./providers";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Footyedge", template: "%s | Footyedge" },
  description: "Private 2026/27 football match statistics, live scores, fixtures and results.",
  robots: { index: false, follow: false, noarchive: true }
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#080808"
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  let session: string | null = null;
  const endpoint = process.env.NEXT_PUBLIC_APPWRITE_ENDPOINT;
  const projectId = process.env.NEXT_PUBLIC_APPWRITE_PROJECT_ID;

  if (endpoint && projectId) {
    try {
      const helpers = createNextServerHelpers({ endpoint, projectId });
      session = (await helpers.readSessionCookie()) ?? null;
    } catch {
      // Treat an unavailable or invalid session cookie as signed out.
      session = null;
    }
  }

  return <html lang="en"><body><Providers session={session}>{children}</Providers></body></html>;
}