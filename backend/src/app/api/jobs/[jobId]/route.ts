import { NextRequest, NextResponse } from "next/server";
import { downloadJsonFromMinio } from "@/lib/minio";
import { connectMongo, JobModel } from "@/lib/mongodb";

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ jobId: string }> }
) {
  try {
    const { jobId } = await context.params;
    await connectMongo();
    const job = await JobModel.findOne({ job_id: jobId }).lean();
    if (!job) {
      return NextResponse.json({ error: `Job '${jobId}' not found` }, { status: 404 });
    }

    let artifact: unknown = null;
    if (job.status === "COMPLETED" && job.minio_result_bucket && job.minio_result_key) {
      artifact = await downloadJsonFromMinio(job.minio_result_bucket, job.minio_result_key);
    }

    return NextResponse.json({
      job_id: job.job_id,
      job_type: job.job_type,
      scenario_id: job.scenario_id,
      status: job.status,
      kpi_summary: job.kpi_summary ?? {},
      minio_result_bucket: job.minio_result_bucket ?? null,
      minio_result_key: job.minio_result_key ?? null,
      duration_seconds: job.duration_seconds ?? null,
      error: job.error ?? null,
      created_at: job.created_at,
      completed_at: job.completed_at ?? null,
      artifact,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to fetch job details";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
