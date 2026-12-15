import { NextRequest, NextResponse } from "next/server";

const ALLOWED_ORIGIN = process.env.CORS_ORIGIN || "*";

function applyCorsHeaders(response: NextResponse): NextResponse {
  response.headers.set("Access-Control-Allow-Origin", ALLOWED_ORIGIN);
  response.headers.set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
  response.headers.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
  return response;
}

export function middleware(request: NextRequest) {
  if (request.method === "OPTIONS") {
    return applyCorsHeaders(new NextResponse(null, { status: 204 }));
  }
  return applyCorsHeaders(NextResponse.next());
}

export const config = {
  matcher: "/api/:path*",
};
