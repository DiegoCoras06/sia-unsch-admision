// Lambda del procesador asíncrono (ADR-012 y ADR-021).
import { createApplication, type Application } from './app.js';
import { loadAwsParameters } from './shared/config/aws-parameters.js';
import { loadEnv } from './shared/config/env.js';
import { processSqsBatch, type SqsBatchEvent } from './shared/events/sqs-batch.js';
import { tasks, type TaskName } from './worker/tasks.js';

let applicationPromise: Promise<Application> | undefined;

async function getApplication(): Promise<Application> {
  applicationPromise ??= (async () => {
    const prefix = process.env['CONFIG_PARAMETER_PREFIX'];
    if (prefix) {
      const region = process.env['AWS_REGION'] ?? process.env['SQS_REGION'] ?? 'us-east-2';
      Object.assign(process.env, await loadAwsParameters(prefix, region));
    }
    const env = loadEnv();
    if (env.APP_ENV === 'demo') {
      const database = new URL(env.DATABASE_URL);
      if (
        database.pathname !== '/sia_unsch_demo' ||
        decodeURIComponent(database.username) !== 'sia_demo_lambda' ||
        !env.DB_SSL_CA
      ) {
        throw new Error('El Worker de la demo exige la base y el rol aislados con TLS verificado.');
      }
      if (!env.SQS_QUEUE_URL || new URL(env.SQS_QUEUE_URL).pathname.split('/').at(-1) !== 'sia-unsch-demo-events') {
        throw new Error('El Worker de la demo exige la cola exclusiva de eventos.');
      }
    }
    return createApplication(env);
  })();
  return applicationPromise;
}

export async function handler(event: { task?: string; applicantCode?: string } | SqsBatchEvent) {
  const application = await getApplication();
  try {
    if ('Records' in event)
      return await processSqsBatch(event, (eventId) => application.outbox.processEvent(eventId), application.logger);

    if (event.task === 'dossier.reconcile' && event.applicantCode && /^\d{8}$/.test(event.applicantCode)) {
      return { reconciled: await application.reconcileDemoDossier(event.applicantCode) };
    }

    const name = (event.task ?? 'outbox.dispatch') as TaskName;
    const task = tasks[name];
    if (!task) throw new Error(`Tarea desconocida: ${name}`);
    const result = await task(application);
    application.logger.info({ task: name, ...result }, 'tarea completada');
    return result;
  } finally {
    if (process.env['APP_ENV'] === 'demo') await application.db.$disconnect();
  }
}
