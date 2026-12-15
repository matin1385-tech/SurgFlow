import amqplib, { type Channel, type ChannelModel } from "amqplib";
import { env } from "@/lib/env";
import type { JobCompletionEvent, JobMessage } from "@/lib/types";

interface RabbitCache {
  connection: ChannelModel | null;
  channel: Channel | null;
}

const globalWithRabbit = globalThis as typeof globalThis & {
  __surgflowRabbit?: RabbitCache;
};

const cache: RabbitCache = globalWithRabbit.__surgflowRabbit ?? {
  connection: null,
  channel: null,
};
globalWithRabbit.__surgflowRabbit = cache;

async function ensureTopology(channel: Channel): Promise<void> {
  await channel.assertExchange(env.rabbitmqDlxExchange, "fanout", { durable: true });
  await channel.assertQueue(env.rabbitmqDlqName, { durable: true });
  await channel.bindQueue(env.rabbitmqDlqName, env.rabbitmqDlxExchange, "");

  await channel.assertExchange(env.rabbitmqEventsExchange, "fanout", { durable: true });

  const queueArgs = { "x-dead-letter-exchange": env.rabbitmqDlxExchange };
  for (const q of [
    env.rabbitmqOptimizationQueue,
    env.rabbitmqRescheduleQueue,
    env.rabbitmqSimulationQueue,
  ]) {
    await channel.assertQueue(q, { durable: true, arguments: queueArgs });
  }
}

async function getConnection(): Promise<ChannelModel> {
  if (cache.connection) return cache.connection;
  const conn = await amqplib.connect(env.rabbitmqUrl);
  conn.on("close", () => {
    cache.connection = null;
    cache.channel = null;
  });
  conn.on("error", () => {
    cache.connection = null;
    cache.channel = null;
  });
  cache.connection = conn;
  return conn;
}

async function getPublishChannel(): Promise<Channel> {
  if (cache.channel) return cache.channel;
  const conn = await getConnection();
  const ch = await conn.createChannel();
  await ensureTopology(ch);
  cache.channel = ch;
  return ch;
}

export async function publishJobToQueue(
  queueName: string,
  message: JobMessage
): Promise<void> {
  const channel = await getPublishChannel();
  const body = Buffer.from(JSON.stringify(message), "utf-8");
  channel.sendToQueue(queueName, body, {
    persistent: true,
    contentType: "application/json",
    correlationId: message.job_id,
  });
}

/**
 * Subscribe to the RabbitMQ `job_events` fanout exchange for a specific job_id
 * to stream real-time completion/failure notifications over SSE.
 */
export async function subscribeToJobEvent(
  jobId: string,
  onEvent: (event: JobCompletionEvent) => void
): Promise<() => Promise<void>> {
  const conn = await getConnection();
  const ch = await conn.createChannel();
  await ch.assertExchange(env.rabbitmqEventsExchange, "fanout", { durable: true });

  const { queue } = await ch.assertQueue("", { exclusive: true, autoDelete: true });
  await ch.bindQueue(queue, env.rabbitmqEventsExchange, "");

  const { consumerTag } = await ch.consume(
    queue,
    (msg) => {
      if (!msg) return;
      try {
        const parsed = JSON.parse(msg.content.toString("utf-8")) as JobCompletionEvent;
        if (parsed.job_id === jobId) {
          onEvent(parsed);
        }
      } catch {
        // Ignore malformed event frames
      }
    },
    { noAck: true }
  );

  return async () => {
    try {
      await ch.cancel(consumerTag);
      await ch.close();
    } catch {
      // Ignore cleanup errors on closed channels
    }
  };
}
