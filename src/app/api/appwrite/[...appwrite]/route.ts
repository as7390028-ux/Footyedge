import { createAppwriteHandlers } from "@appwrite.io/react/handlers/next";
import { NextRequest, NextResponse } from "next/server";

function getHandlers() {
  const endpoint = process.env.NEXT_PUBLIC_APPWRITE_ENDPOINT;
  const projectId = process.env.NEXT_PUBLIC_APPWRITE_PROJECT_ID;
  const apiKey = process.env.APPWRITE_API_KEY;

  if (!endpoint || !projectId || !apiKey) return null;

  return createAppwriteHandlers({
    endpoint,
    projectId,
    apiKey,
    basePath: "/api/appwrite",
    redirects: {
      success: "/dashboard",
      failure: "/login?error=auth"
    }
  });
}

export async function GET(request: NextRequest) {
  const handlers = getHandlers();
  if (!handlers) {
    return NextResponse.json({ error: "Appwrite server configuration is incomplete." }, { status: 503 });
  }
  return handlers.GET(request);
}

export async function POST(request: NextRequest) {
  const handlers = getHandlers();
  if (!handlers) {
    return NextResponse.json({ error: "Appwrite server configuration is incomplete." }, { status: 503 });
  }
  return handlers.POST(request);
}
