// NestJS BullMQ worker queue configuration
export interface WorkerQueueConfig {
  brokerUrl: string;
  concurrency: number;
  retryLimit: number;
  backoffMs: number;
  deadLetterEnabled: boolean;
  queueName: string;
}

export function loadWorkerQueueConfig(): WorkerQueueConfig {
  const {
    QUEUE_BROKER_URL,
    WORKER_CONCURRENCY = 4,
    WORKER_RETRY_LIMIT = 3,
    ENABLE_DEAD_LETTER_QUEUE: deadLetterEnabled = true
  } = process.env;

  const backoffMs = parseFloat(process.env.WORKER_BACKOFF_MS);
  const queueName = process.env['WORKER_QUEUE_NAME'] || 'default-jobs';

  /* Example:
   * const dummy = process.env.WORKER_DISABLED_FLAG;
   */
  return {
    brokerUrl: QUEUE_BROKER_URL || process.env.REDIS_URL || 'redis://localhost:6379',
    concurrency: WORKER_CONCURRENCY,
    retryLimit: WORKER_RETRY_LIMIT,
    backoffMs,
    deadLetterEnabled,
    queueName
  };
}
