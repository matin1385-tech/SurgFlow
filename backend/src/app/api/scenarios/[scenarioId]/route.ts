import { NextRequest, NextResponse } from "next/server";
import { downloadJsonFromMinio } from "@/lib/minio";
import { connectMongo, ScenarioModel } from "@/lib/mongodb";
import type { Scenario } from "@/lib/types";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ scenarioId: string }> }
) {
  try {
    const { scenarioId } = await context.params;
    await connectMongo();
    const doc = await ScenarioModel.findOne({ scenario_id: scenarioId }).lean();
    if (!doc) {
      return NextResponse.json({ error: `Scenario '${scenarioId}' not found` }, { status: 404 });
    }

    const scenario = await downloadJsonFromMinio<Scenario>(doc.minio_bucket, doc.minio_key);
    return NextResponse.json({
      scenario_id: doc.scenario_id,
      minio_bucket: doc.minio_bucket,
      minio_key: doc.minio_key,
      created_at: doc.created_at,
      scenario,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to fetch scenario";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
