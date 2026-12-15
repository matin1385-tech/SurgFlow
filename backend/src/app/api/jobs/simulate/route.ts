import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { env } from "@/lib/env";
import { connectMongo, JobModel, ScenarioModel } from "@/lib/mongodb";
import { publishJobToQueue } from "@/lib/rabbitmq";
import type { JobMessage } from "@/lib/types";

const SimulateRequestSchema = z.object({
  scenario_id: z.string().min(1),
  schedule_job_id: z.string().min(1).optional(),
  schedule_result_key: z.string().min(1).optional(),
  scheduled_cases: z.array(z.record(z.unknown())).optional(),
  simulation_config: z
    .object({
      iterations: z.number().int().min(10).max(10000).optional(),
      on_time_tolerance_min: z.number().int().min(0).max(60).optional(),
      seed: z.number().int().nullable().optional(),
    })
    .optional(),
});

export async function POST(request: NextRequest) {
  try {
    const body = SimulateRequestSchema.parse(await request.json());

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

    let scheduleResultKey = body.schedule_result_key;
    if (!scheduleResultKey && body.schedule_job_id) {
      const targetJob = await JobModel.findOne({ job_id: body.schedule_job_id }).lean();
      if (!targetJob || !targetJob.minio_result_key) {
        return NextResponse.json(
          { error: `Schedule job '${body.schedule_job_id}' has no completed artifact` },
          { status: 400 }
        );
      }
      scheduleResultKey = targetJob.minio_result_key;
    }

    if (!scheduleResultKey && !body.scheduled_cases) {
      return NextResponse.json(
        { error: "Provide 'schedule_job_id', 'schedule_result_key', or inline 'scheduled_cases'." },
        { status: 400 }
      );
    }

    const jobId = `job-sim-${crypto.randomBytes(5).toString("hex")}`;
    const params: Record<string, unknown> = {
      simulation_config: body.simulation_config ?? { iterations: 500 },
    };
    if (scheduleResultKey) params.schedule_result_key = scheduleResultKey;
    if (body.scheduled_cases) params.scheduled_cases = body.scheduled_cases;

    await JobModel.create({
      job_id: jobId,
      job_type: "SIMULATE",
      scenario_id: body.scenario_id,
      status: "QUEUED",
      minio_input_key: scenarioDoc.minio_key,
      params,
    });

    const msg: JobMessage = {
      job_id: jobId,
      job_type: "SIMULATE",
      scenario_id: body.scenario_id,
      minio_input_key: scenarioDoc.minio_key,
      params,
    };
    await publishJobToQueue(env.rabbitmqSimulationQueue, msg);

    return NextResponse.json(
      {
        job_id: jobId,
        job_type: "SIMULATE",
        scenario_id: body.scenario_id,
        status: "QUEUED",
      },
      { status: 202 }
    );
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: "Invalid simulation request", details: error.flatten() },
        { status: 400 }
      );
    }
    const message = error instanceof Error ? error.message : "Failed to enqueue simulation job";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
