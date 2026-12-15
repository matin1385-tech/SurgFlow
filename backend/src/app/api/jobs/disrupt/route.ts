import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { env } from "@/lib/env";
import { connectMongo, JobModel, ScenarioModel } from "@/lib/mongodb";
import { publishJobToQueue } from "@/lib/rabbitmq";
import type { JobMessage } from "@/lib/types";

const OverrunSchema = z.object({
  disruption_type: z.literal("OVERRUN"),
  current_time_min: z.number().int().min(0).max(1440),
  case_id: z.string().min(1),
  overrun_minutes: z.number().int().min(1).max(360),
});

const EmergencySchema = z.object({
  disruption_type: z.literal("EMERGENCY"),
  current_time_min: z.number().int().min(0).max(1440),
  max_start_delay_min: z.number().int().min(5).max(120).optional(),
  specialty: z.enum(["GENERAL", "CARDIAC", "ORTHOPEDIC", "NEURO"]).optional(),
  duration_min: z.number().int().min(15).max(360).optional(),
  requires_icu: z.boolean().optional(),
  emergency_case: z.record(z.unknown()).optional(),
});

const DisruptRequestSchema = z.object({
  scenario_id: z.string().min(1),
  baseline_job_id: z.string().min(1).optional(),
  baseline_schedule_key: z.string().min(1).optional(),
  scheduled_cases: z.array(z.record(z.unknown())).optional(),
  disruption: z.discriminatedUnion("disruption_type", [OverrunSchema, EmergencySchema]),
  reschedule_config: z
    .object({
      freeze_window_min: z.number().int().min(0).max(120).optional(),
      allow_freeze_override_for_emergency: z.boolean().optional(),
      solver_config: z.record(z.unknown()).optional(),
    })
    .optional(),
});

export async function POST(request: NextRequest) {
  try {
    const body = DisruptRequestSchema.parse(await request.json());

    await connectMongo();
    const scenarioDoc = await ScenarioModel.findOne({
      scenario_id: body.scenario_id,
    }).lean();
    if (!scenarioDoc) {
      return NextResponse.json(
        { error: `Scenario '${body.scenario_id}' not found` },
        { status: 404 }
      );
    }

    let baselineScheduleKey = body.baseline_schedule_key;
    if (!baselineScheduleKey && body.baseline_job_id) {
      const baseJob = await JobModel.findOne({ job_id: body.baseline_job_id }).lean();
      if (!baseJob || !baseJob.minio_result_key) {
        return NextResponse.json(
          { error: `Baseline job '${body.baseline_job_id}' has no completed schedule artifact` },
          { status: 400 }
        );
      }
      baselineScheduleKey = baseJob.minio_result_key;
    }

    if (!baselineScheduleKey && !body.scheduled_cases) {
      return NextResponse.json(
        { error: "Provide 'baseline_job_id', 'baseline_schedule_key', or inline 'scheduled_cases'." },
        { status: 400 }
      );
    }

    const jobId = `job-rsch-${crypto.randomBytes(5).toString("hex")}`;
    const params: Record<string, unknown> = {
      disruption: body.disruption,
      reschedule_config: body.reschedule_config ?? {},
    };
    if (baselineScheduleKey) params.baseline_schedule_key = baselineScheduleKey;
    if (body.scheduled_cases) params.scheduled_cases = body.scheduled_cases;

    await JobModel.create({
      job_id: jobId,
      job_type: "RESCHEDULE",
      scenario_id: body.scenario_id,
      status: "QUEUED",
      minio_input_key: scenarioDoc.minio_key,
      params,
    });

    const msg: JobMessage = {
      job_id: jobId,
      job_type: "RESCHEDULE",
      scenario_id: body.scenario_id,
      minio_input_key: scenarioDoc.minio_key,
      params,
    };
    await publishJobToQueue(env.rabbitmqRescheduleQueue, msg);

    return NextResponse.json(
      {
        job_id: jobId,
        job_type: "RESCHEDULE",
        scenario_id: body.scenario_id,
        status: "QUEUED",
      },
      { status: 202 }
    );
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: "Invalid disruption payload", details: error.flatten() },
        { status: 400 }
      );
    }
    const message = error instanceof Error ? error.message : "Failed to enqueue reschedule job";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
