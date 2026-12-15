import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { env } from "@/lib/env";
import { downloadJsonFromMinio, uploadJsonToMinio } from "@/lib/minio";
import { connectMongo, ScenarioModel } from "@/lib/mongodb";
import type { Scenario } from "@/lib/types";
import { CustomScenarioSchema } from "@/lib/scenario-schema";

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

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ scenarioId: string }> }
) {
  try {
    const { scenarioId } = await context.params;
    const parsed = CustomScenarioSchema.parse(await request.json());
    const scenario: Scenario = { ...parsed, scenario_id: scenarioId };
    const minioKey = `scenarios/${scenarioId}.json`;

    await uploadJsonToMinio(env.minioBucketSchedules, minioKey, scenario);
    await connectMongo();
    await ScenarioModel.findOneAndUpdate(
      { scenario_id: scenarioId },
      {
        $set: {
          scenario_id: scenarioId,
          name: scenario.name,
          num_ors: scenario.resources.operating_rooms.length,
          num_surgeons: scenario.resources.surgeons.length,
          num_anesthesiologists: scenario.resources.anesthesiologists.length,
          num_cases: scenario.cases.length,
          icu_bed_capacity: scenario.resources.icu_bed_capacity,
          minio_bucket: env.minioBucketSchedules,
          minio_key: minioKey,
        },
      },
      { upsert: true, new: true }
    );

    return NextResponse.json({
      scenario_id: scenarioId,
      minio_bucket: env.minioBucketSchedules,
      minio_key: minioKey,
      scenario,
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: "Invalid scenario update payload", details: error.flatten() },
        { status: 400 }
      );
    }
    const message = error instanceof Error ? error.message : "Failed to update scenario";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
