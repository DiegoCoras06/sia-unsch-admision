import { describe, expect, it, jest } from '@jest/globals';
import express from 'express';

const fileTypes = {
  pdf: 'application/pdf',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  image: 'image/png',
};
const bytes = Buffer.from([0x50, 0x4b, 0x00, 0x80, 0xff]);
const app = express();
for (const [format, mime] of Object.entries(fileTypes)) {
  app.get(`/files/${format}`, (_req, res) => res.type(mime).send(bytes));
}
app.get('/health', (_req, res) => res.json({ status: 'ready' }));

const disconnect = jest.fn(async () => undefined);
jest.unstable_mockModule('../../src/app.js', () => ({ createApplication: () => ({ app, db: { $disconnect: disconnect } }) }));
jest.unstable_mockModule('../../src/shared/config/env.js', () => ({ loadEnv: () => ({ APP_ENV: 'demo' }) }));
jest.unstable_mockModule('../../src/shared/config/aws-parameters.js', () => ({ loadAwsParameters: async () => ({}) }));
const { handler } = await import('../../src/lambda-api.js');

const invoke = (path: string) =>
  handler(
    {
      version: '2.0',
      rawPath: path,
      rawQueryString: '',
      headers: {},
      requestContext: { http: { method: 'GET', sourceIp: '127.0.0.1' } },
    },
    {} as Parameters<typeof handler>[1],
    () => {},
  );

describe('respuestas Lambda para API Gateway HTTP', () => {
  it.each(Object.entries(fileTypes))('conserva los bytes de %s en la respuesta binaria', async (format, mime) => {
    const result = await invoke(`/files/${format}`);
    expect(result).toMatchObject({
      statusCode: 200,
      isBase64Encoded: true,
      headers: { 'content-type': mime },
    });
    expect(Buffer.from(result.body, 'base64')).toEqual(bytes);
  });

  it('conserva las respuestas JSON en texto', async () => {
    const result = await invoke('/health');
    expect(result).toMatchObject({ statusCode: 200, isBase64Encoded: false });
    expect(JSON.parse(result.body)).toEqual({ status: 'ready' });
  });

  it('libera la conexión después de responder cada invocación de la demo', async () => {
    disconnect.mockClear();
    await invoke('/health');
    await invoke('/files/pdf');
    expect(disconnect).toHaveBeenCalledTimes(2);
  });
});
