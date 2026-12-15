import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { env } from "@/lib/env";
import { uploadJsonToMinio } from "@/lib/minio";
import { connectMongo, ScenarioModel } from "@/lib/mongodb";
import { generateHospitalScenario } from "@/lib/scenario-generator";

const GenerateSchema = z.object({
  num_ors: z.number().int().min(2).max(30).optional(),
  num_surgeons: z.number().int().min(4).max(120).optional(),
  num_anesthesiologists: z.number().int().min(2).max(50).optional(),
  num_cases: z.number().int().min(5).max(500).optional(),
  c_arm_units: z.number().int().min(1).max(30).optional(),
  laparoscopy_units: z.number().int().min(1).max(30).optional(),
  da_vinci_units: z.number().int().min(1).max(15).optional(),
  icu_bed_capacity: z.number().int().min(2).max(150).optional(),
  icu_stay_window_min: z.number().int().min(60).max(720).optional(),
  or_open_time_min: z.number().int().min(360).max(600).optional(),
  or_close_time_min: z.number().int().min(840).max(1260).optional(),
  or_max_overtime_min: z.number().int().min(0).max(300).optional(),
  seed: z.number().int().optional(),
  scenario_name: z.string().min(1).max(160).optional(),
});

export async function POST(request: NextRequest) {
  try {
    const rawBody = await request.text();
    const parsedInput = rawBody.trim()
      ? GenerateSchema.parse(JSON.parse(rawBody))
      : {};

    const scenario = generateHospitalScenario(parsedInput);
    const minioKey = `scenarios/${scenario.scenario_id}.json`;

    await uploadJsonToMinio(env.minioBucketSchedules, minioKey, scenario);
    await connectMongo();
    await ScenarioModel.create({
      scenario_id: scenario.scenario_id,
      name: scenario.name,
      num_ors: scenario.resources.operating_rooms.length,
      num_surgeons: scenario.resources.surgeons.length,
      num_anesthesiologists: scenario.resources.anesthesiologists.length,
      num_cases: scenario.cases.length,
      icu_bed_capacity: scenario.resources.icu_bed_capacity,
      minio_bucket: env.minioBucketSchedules,
      minio_key: minioKey,
    });

    return NextResponse.json(
      {
        scenario_id: scenario.scenario_id,
        minio_bucket: env.minioBucketSchedules,
        minio_key: minioKey,
        scenario,
      },
      { status: 201 }
    );
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: "Invalid scenario generation parameters", details: error.flatten() },
        { status: 400 }
      );
    }
    const message = error instanceof Error ? error.message : "Failed to generate scenario";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
