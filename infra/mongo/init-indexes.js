// MongoDB initialization script for SurgFlow
// Executed automatically on first container startup via /docker-entrypoint-initdb.d/

const dbName = process.env.MONGO_INITDB_DATABASE || "surgflow";
const surgflowDb = db.getSiblingDB(dbName);

// Create collections
surgflowDb.createCollection("scenarios");
surgflowDb.createCollection("jobs");
surgflowDb.createCollection("schedules");

// Scenarios indexes
surgflowDb.scenarios.createIndex({ scenario_id: 1 }, { unique: true });
surgflowDb.scenarios.createIndex({ created_at: -1 });

// Jobs indexes
surgflowDb.jobs.createIndex({ job_id: 1 }, { unique: true });
surgflowDb.jobs.createIndex({ scenario_id: 1, created_at: -1 });
surgflowDb.jobs.createIndex({ status: 1, updated_at: -1 });
surgflowDb.jobs.createIndex({ job_type: 1, status: 1 });

// Schedules indexes
surgflowDb.schedules.createIndex({ schedule_id: 1 }, { unique: true });
surgflowDb.schedules.createIndex({ job_id: 1 });
surgflowDb.schedules.createIndex({ scenario_id: 1, created_at: -1 });

print(`[SurgFlow] Initialized database '${dbName}' with indexes.`);
