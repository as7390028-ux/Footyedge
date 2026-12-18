import { createAppwriteHandlers } from "@appwrite.io/react/handlers/next";

const endpoint = process.env.NEXT_PUBLIC_APPWRITE_ENDPOINT;
const projectId = process.env.NEXT_PUBLIC_APPWRITE_PROJECT_ID;
const apiKey = process.env.APPWRITE_API_KEY;

if (!endpoint || !projectId || !apiKey) {
  throw new Error("Appwrite server configuration is incomplete.");
}

const handlers = createAppwriteHandlers({
  endpoint,
  projectId,
  apiKey,
  basePath: "/api/appwrite"
});

export const GET = handlers.GET;

/** Public account creation is deliberately disabled. Accounts must be invited by an owner. */
export async function POST(request: Request) {
  const pathname = new URL(request.url).pathname;
  if (pathname.includes("/sign-up")) {
    return new Response("Public registration is disabled. Football Lab is invitation-only.", {
      status: 403,
      headers: { "Content-Type": "text/plain; charset=utf-8" }
    });
  }
  return handlers.POST(request);
}
