import { NextRequest, NextResponse } from "next/server";

/**
 * Fail-closed access gate.
 *
 * Authentication is intentionally NOT simulated with a client-controlled cookie.
 * Until a verified server-side auth adapter is configured, all private routes
 * remain inaccessible. The public login page explains the invitation-only policy.
 */
export function middleware(request: NextRequest) {
  const path = request.nextUrl.pathname;
  if (path === "/login" || path.startsWith("/_next/") || path === "/favicon.ico") {
    return NextResponse.next();
  }
  const loginUrl = new URL("/login", request.url);
  loginUrl.searchParams.set("next", path);
  return NextResponse.redirect(loginUrl);
}

export const config = {
  matcher: ["/((?!api/auth/callback).*)"]
};
