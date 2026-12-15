import { NextResponse } from "next/server";

export async function GET() {
  return NextResponse.json({
    service: "surgflow-backend",
    status: "ok",
    timestamp: new Date().toISOString(),
  });
}
