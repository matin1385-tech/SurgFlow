import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { downloadJsonFromMinio } from "@/lib/minio";
import { connectMongo, ScenarioModel } from "@/lib/mongodb";
import { validateSchedule } from "@/lib/schedule-validator";
import type { Scenario, ScheduledCase } from "@/lib/types";

const ScheduledCaseSchema = z.object({
  case_id: z.string().min(1),
  or_id: z.string().min(1),
  surgeon_id: z.string().min(1),
  anesthesiologist_id: z.string().min(1),
  start_time_min: z.number().int().min(0),
  end_time_min: z.number().int().min(0),
  turnover_end_min: z.number().int().min(0),
  duration_min: z.number().int().min(1),
  overtime_min: z.number().int().min(0).default(0),
  is_locked: z.boolean().default(false),
  deviation_min: z.number().int().min(0).default(0),
});

const ValidateRequestSchema = z.object({
  scenario_id: z.string().min(1).optional(),
  scenario: z.record(z.unknown()).optional(),
  scheduled_cases: z.array(ScheduledCaseSchema),
});

export async function POST(request: NextRequest) {
  try {
    const body = ValidateRequestSchema.parse(await request.json());

    let scenario: Scenario;
    if (body.scenario) {
      scenario = body.scenario as unknown as Scenario;
    } else if (body.scenario_id) {
      await connectMongo();
      const doc = await ScenarioModel.findOne({ scenario_id: body.scenario_id }).lean();
      if (!doc) {
        return NextResponse.json(
          { error: `Scenario '${body.scenario_id}' not found` },
          { status: 404 }
        );
      }
      scenario = await downloadJsonFromMinio<Scenario>(doc.minio_bucket, doc.minio_key);
    } else {
      return NextResponse.json(
        { error: "Provide either 'scenario' or 'scenario_id' for validation." },
        { status: 400 }
      );
    }

    const result = validateSchedule(scenario, body.scheduled_cases as ScheduledCase[]);
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: "Invalid validation payload", details: error.flatten() },
        { status: 400 }
      );
    }
    const message = error instanceof Error ? error.message : "Schedule validation failed";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
