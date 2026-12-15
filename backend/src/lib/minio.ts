import { Client as MinioClient } from "minio";
import { env } from "@/lib/env";

function parseEndpoint(raw: string): { endPoint: string; port: number } {
  const cleaned = raw.replace(/^https?:\/\//, "");
  const [host, portStr] = cleaned.split(":");
  return {
    endPoint: host || "localhost",
    port: portStr ? parseInt(portStr, 10) : 9000,
  };
}

const globalWithMinio = globalThis as typeof globalThis & {
  __surgflowMinio?: MinioClient;
  __surgflowBucketsReady?: boolean;
};

export function getMinioClient(): MinioClient {
  if (!globalWithMinio.__surgflowMinio) {
    const { endPoint, port } = parseEndpoint(env.minioEndpoint);
    globalWithMinio.__surgflowMinio = new MinioClient({
      endPoint,
      port,
      useSSL: env.minioUseSsl,
      accessKey: env.minioAccessKey,
      secretKey: env.minioSecretKey,
    });
  }
  return globalWithMinio.__surgflowMinio;
}

export async function ensureMinioBuckets(): Promise<void> {
  if (globalWithMinio.__surgflowBucketsReady) return;
  const client = getMinioClient();
  for (const bucket of [env.minioBucketSchedules, env.minioBucketReports]) {
    const exists = await client.bucketExists(bucket);
    if (!exists) {
      await client.makeBucket(bucket);
    }
  }
  globalWithMinio.__surgflowBucketsReady = true;
}

export async function uploadJsonToMinio(
  bucket: string,
  objectKey: string,
  payload: unknown
): Promise<string> {
  await ensureMinioBuckets();
  const client = getMinioClient();
  const body = Buffer.from(JSON.stringify(payload), "utf-8");
  await client.putObject(bucket, objectKey, body, body.length, {
    "Content-Type": "application/json",
  });
  return objectKey;
}

export async function downloadJsonFromMinio<T = unknown>(
  bucket: string,
  objectKey: string
): Promise<T> {
  const client = getMinioClient();
  const stream = await client.getObject(bucket, objectKey);
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf-8")) as T;
}
