import type { Metadata } from "next";
import { LoginForm } from "./login-form";

export const metadata: Metadata = {
  title: "Sign in",
  description: "Sign in to the private Footyedge football statistics workspace.",
  robots: { index: false, follow: false }
};

export default function LoginPage() {
  return <LoginForm />;
}
