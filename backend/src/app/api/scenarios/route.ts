import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { env } from "@/lib/env";
import { uploadJsonToMinio } from "@/lib/minio";
import { connectMongo, ScenarioModel } from "@/lib/mongodb";
import { CustomScenarioSchema } from "@/lib/scenario-schema";
import type { Scenario } from "@/lib/types";

export async function GET() {
  try {
    await connectMongo();
    const docs = await ScenarioModel.find({})
      .sort({ created_at: -1 })
      .limit(30)
      .lean();
    return NextResponse.json({ scenarios: docs });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to list scenarios";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const parsed = CustomScenarioSchema.parse(await request.json());
    const scenarioId =
      parsed.scenario_id && parsed.scenario_id.trim()
        ? parsed.scenario_id.trim()
        : `scn-custom-${crypto.randomBytes(4).toString("hex")}`;

    const scenario: Scenario = {
      ...parsed,
      scenario_id: scenarioId,
    };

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

    return NextResponse.json(
      {
        scenario_id: scenarioId,
        minio_bucket: env.minioBucketSchedules,
        minio_key: minioKey,
        scenario,
      },
      { status: 201 }
    );
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: "Invalid custom scenario payload", details: error.flatten() },
        { status: 400 }
      );
    }
    const message = error instanceof Error ? error.message : "Failed to save custom scenario";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
