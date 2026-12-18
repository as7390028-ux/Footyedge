import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Football Lab",
  description: "Private football intelligence and analytics platform.",
  robots: { index: false, follow: false, noarchive: true }
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}