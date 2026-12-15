export const env = {
  mongoUri:
    process.env.MONGO_URI ||
    "mongodb://surgflow_admin:surgflow_secret_change_me@localhost:27017/surgflow?authSource=admin",
  rabbitmqUrl:
    process.env.RABBITMQ_URL ||
    "amqp://surgflow:surgflow_mq_secret_change_me@localhost:5672/",
  rabbitmqOptimizationQueue:
    process.env.RABBITMQ_OPTIMIZATION_QUEUE || "optimization_queue",
  rabbitmqRescheduleQueue:
    process.env.RABBITMQ_RESCHEDULE_QUEUE || "reschedule_queue",
  rabbitmqSimulationQueue:
    process.env.RABBITMQ_SIMULATION_QUEUE || "simulation_queue",
  rabbitmqEventsExchange: process.env.RABBITMQ_EVENTS_EXCHANGE || "job_events",
  rabbitmqDlxExchange: process.env.RABBITMQ_DLX_EXCHANGE || "surgflow.dlx",
  rabbitmqDlqName: process.env.RABBITMQ_DLQ_NAME || "surgflow_dead_letter",
  minioEndpoint: process.env.MINIO_ENDPOINT || "localhost:9000",
  minioAccessKey: process.env.MINIO_ROOT_USER || "surgflow_minio",
  minioSecretKey:
    process.env.MINIO_ROOT_PASSWORD || "surgflow_minio_secret_change_me",
  minioUseSsl: process.env.MINIO_USE_SSL === "true",
  minioBucketSchedules: process.env.MINIO_BUCKET_SCHEDULES || "or-schedules",
  minioBucketReports: process.env.MINIO_BUCKET_REPORTS || "monte-carlo-reports",
} as const;
