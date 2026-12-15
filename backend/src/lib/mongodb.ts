import mongoose, { Schema, type Model } from "mongoose";
import { env } from "@/lib/env";

interface MongooseCache {
  conn: typeof mongoose | null;
  promise: Promise<typeof mongoose> | null;
}

const globalWithMongoose = globalThis as typeof globalThis & {
  __surgflowMongoose?: MongooseCache;
};

const cached: MongooseCache = globalWithMongoose.__surgflowMongoose ?? {
  conn: null,
  promise: null,
};
globalWithMongoose.__surgflowMongoose = cached;

export async function connectMongo(): Promise<typeof mongoose> {
  if (cached.conn) return cached.conn;
  if (!cached.promise) {
    cached.promise = mongoose.connect(env.mongoUri, {
      bufferCommands: false,
      serverSelectionTimeoutMS: 5000,
    });
  }
  cached.conn = await cached.promise;
  return cached.conn;
}

// ---------------------------------------------------------------------------
// Scenario Metadata Schema
// ---------------------------------------------------------------------------
export interface ScenarioDocument {
  scenario_id: string;
  name: string;
  num_ors: number;
  num_surgeons: number;
  num_anesthesiologists: number;
  num_cases: number;
  icu_bed_capacity: number;
  minio_bucket: string;
  minio_key: string;
  created_at: Date;
  updated_at: Date;
}

const ScenarioSchema = new Schema<ScenarioDocument>(
  {
    scenario_id: { type: String, required: true, unique: true, index: true },
    name: { type: String, required: true },
    num_ors: { type: Number, required: true },
    num_surgeons: { type: Number, required: true },
    num_anesthesiologists: { type: Number, required: true },
    num_cases: { type: Number, required: true },
    icu_bed_capacity: { type: Number, required: true },
    minio_bucket: { type: String, required: true },
    minio_key: { type: String, required: true },
  },
  { timestamps: { createdAt: "created_at", updatedAt: "updated_at" } }
);

export const ScenarioModel: Model<ScenarioDocument> =
  mongoose.models.Scenario ||
  mongoose.model<ScenarioDocument>("Scenario", ScenarioSchema, "scenarios");

// ---------------------------------------------------------------------------
// Job Tracking Schema
// ---------------------------------------------------------------------------
export interface JobDocument {
  job_id: string;
  job_type: "OPTIMIZE" | "RESCHEDULE" | "SIMULATE";
  scenario_id: string;
  status: "QUEUED" | "PROCESSING" | "COMPLETED" | "FAILED";
  minio_input_key: string;
  minio_result_bucket?: string | null;
  minio_result_key?: string | null;
  params: Record<string, unknown>;
  kpi_summary?: Record<string, unknown>;
  duration_seconds?: number | null;
  error?: string | null;
  started_at?: Date | null;
  completed_at?: Date | null;
  created_at: Date;
  updated_at: Date;
}

const JobSchema = new Schema<JobDocument>(
  {
    job_id: { type: String, required: true, unique: true, index: true },
    job_type: {
      type: String,
      enum: ["OPTIMIZE", "RESCHEDULE", "SIMULATE"],
      required: true,
    },
    scenario_id: { type: String, required: true, index: true },
    status: {
      type: String,
      enum: ["QUEUED", "PROCESSING", "COMPLETED", "FAILED"],
      default: "QUEUED",
      index: true,
    },
    minio_input_key: { type: String, required: true },
    minio_result_bucket: { type: String, default: null },
    minio_result_key: { type: String, default: null },
    params: { type: Schema.Types.Mixed, default: {} },
    kpi_summary: { type: Schema.Types.Mixed, default: {} },
    duration_seconds: { type: Number, default: null },
    error: { type: String, default: null },
    started_at: { type: Date, default: null },
    completed_at: { type: Date, default: null },
  },
  { timestamps: { createdAt: "created_at", updatedAt: "updated_at" } }
);

export const JobModel: Model<JobDocument> =
  mongoose.models.Job || mongoose.model<JobDocument>("Job", JobSchema, "jobs");
