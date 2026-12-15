import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { env } from "@/lib/env";
import { connectMongo, JobModel, ScenarioModel } from "@/lib/mongodb";
import { publishJobToQueue } from "@/lib/rabbitmq";
import type { JobMessage } from "@/lib/types";

const OptimizeRequestSchema = z.object({
  scenario_id: z.string().min(1),
  solver_config: z
    .object({
      time_limit_seconds: z.number().positive().max(300).optional(),
      num_workers: z.number().int().min(1).max(32).optional(),
      duration_quantile: z.number().gt(0.5).lt(0.99).nullable().optional(),
      weights: z
        .object({
          w_idle: z.number().int().min(0).optional(),
          w_overtime: z.number().int().min(0).optional(),
          w_unscheduled: z.number().int().min(1).optional(),
          w_deviation: z.number().int().min(0).optional(),
          room_change_penalty: z.number().int().min(0).optional(),
        })
        .optional(),
    })
    .optional(),
});

export async function POST(request: NextRequest) {
  try {
    const body = OptimizeRequestSchema.parse(await request.json());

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

    const jobId = `job-opt-${crypto.randomBytes(5).toString("hex")}`;
    const params = {
      solver_config: body.solver_config ?? {},
    };

    await JobModel.create({
      job_id: jobId,
      job_type: "OPTIMIZE",
      scenario_id: body.scenario_id,
      status: "QUEUED",
      minio_input_key: scenarioDoc.minio_key,
      params,
    });

    const msg: JobMessage = {
      job_id: jobId,
      job_type: "OPTIMIZE",
      scenario_id: body.scenario_id,
      minio_input_key: scenarioDoc.minio_key,
      params,
    };
    await publishJobToQueue(env.rabbitmqOptimizationQueue, msg);

    return NextResponse.json(
      {
        job_id: jobId,
        job_type: "OPTIMIZE",
        scenario_id: body.scenario_id,
        status: "QUEUED",
      },
      { status: 202 }
    );
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: "Invalid optimization request", details: error.flatten() },
        { status: 400 }
      );
    }
    const message = error instanceof Error ? error.message : "Failed to enqueue optimization job";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
