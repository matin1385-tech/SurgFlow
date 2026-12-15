import { NextRequest } from "next/server";
import { connectMongo, JobModel } from "@/lib/mongodb";
import { subscribeToJobEvent } from "@/lib/rabbitmq";

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ jobId: string }> }
) {
  const { jobId } = await context.params;
  const encoder = new TextEncoder();

  const stream = new ReadableStream({
    async start(controller) {
      let closed = false;
      let unsubscribe: (() => Promise<void>) | null = null;
      let pollTimer: ReturnType<typeof setInterval> | null = null;

      const sendEvent = (eventName: string, data: unknown) => {
        if (closed) return;
        controller.enqueue(
          encoder.encode(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`)
        );
      };

      const cleanup = async () => {
        if (closed) return;
        closed = true;
        if (pollTimer) clearInterval(pollTimer);
        if (unsubscribe) await unsubscribe();
        try {
          controller.close();
        } catch {
          // Stream already closed
        }
      };

      request.signal.addEventListener("abort", () => {
        void cleanup();
      });

      try {
        await connectMongo();
        const existing = await JobModel.findOne({ job_id: jobId }).lean();
        if (!existing) {
          sendEvent("error", { error: `Job '${jobId}' not found` });
          await cleanup();
          return;
        }

        // Immediately emit current state
        sendEvent("status", {
          job_id: existing.job_id,
          status: existing.status,
          kpi_summary: existing.kpi_summary ?? {},
          error: existing.error ?? null,
        });

        if (existing.status === "COMPLETED" || existing.status === "FAILED") {
          await cleanup();
          return;
        }

        // Subscribe to RabbitMQ `job_events` fanout for instant push notification
        unsubscribe = await subscribeToJobEvent(jobId, (event) => {
          sendEvent("status", event);
          if (event.status === "COMPLETED" || event.status === "FAILED") {
            void cleanup();
          }
        });

        // Lightweight fallback poll every 1.5s for PROCESSING transition & safety net
        let lastStatus: string = existing.status;
        pollTimer = setInterval(async () => {
          if (closed) return;
          try {
            const latest = await JobModel.findOne({ job_id: jobId }).lean();
            if (!latest) return;
            if (latest.status !== lastStatus) {
              lastStatus = latest.status;
              sendEvent("status", {
                job_id: latest.job_id,
                status: latest.status,
                kpi_summary: latest.kpi_summary ?? {},
                minio_result_bucket: latest.minio_result_bucket ?? null,
                minio_result_key: latest.minio_result_key ?? null,
                error: latest.error ?? null,
              });
              if (latest.status === "COMPLETED" || latest.status === "FAILED") {
                await cleanup();
              }
            }
          } catch {
            // Transient poll failure ignored
          }
        }, 1500);
      } catch (err) {
        sendEvent("error", {
          error: err instanceof Error ? err.message : "SSE stream initialization failed",
        });
        await cleanup();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "Access-Control-Allow-Origin": process.env.CORS_ORIGIN || "*",
    },
  });
}
