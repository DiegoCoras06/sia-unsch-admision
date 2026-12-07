import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { Script } from 'node:vm';
import { launchE2eBrowser } from './e2e-browser.mjs';

const origin = new URL(process.env.BASE_URL ?? 'http://127.0.0.1:3100').origin;
const artifacts = path.resolve(process.argv[2] ?? '.e2e-artifacts/swagger');
const docsPath = '/api/docs/';
const readyPath = '/api/v1/health/ready';
const assets = ['swagger-ui-bundle.js', 'swagger-ui-standalone-preset.js', 'swagger-ui-init.js', 'swagger-ui.css'];
const browser = await launchE2eBrowser();

try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1080 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error' && /MIME|content security policy/i.test(message.text())) {
      errors.push(message.text());
    }
  });

  const assetResponses = assets.map((asset) => page.waitForResponse(`${origin}${docsPath}${asset}`));
  const [html, ...responses] = await Promise.all([page.goto(`${origin}${docsPath}`), ...assetResponses]);
  assert.equal(html?.status(), 200);
  assert.match(html.headers()['content-security-policy'] ?? '', /script-src 'self'/);
  assert.equal(html.headers()['x-content-type-options'], 'nosniff');

  for (const [index, response] of responses.entries()) {
    const asset = assets[index];
    const mime = response.headers()['content-type'];
    const body = await response.text();
    assert.equal(response.status(), 200, `${asset}: HTTP ${response.status()} ${body.slice(0, 200)}`);
    assert.equal(response.headers()['x-content-type-options'], 'nosniff');
    if (asset.endsWith('.css')) {
      assert.match(mime, /^text\/css\b/);
      assert.match(body, /\.swagger-ui[ .:{]/);
    } else {
      assert.match(mime, /^(?:text|application)\/javascript\b/);
      new Script(body, { filename: asset });
    }
    console.log(`${asset} · HTTP 200 · ${mime}`);
  }

  const tag = page.locator('.opblock-tag-section').filter({
    has: page.locator('.opblock-tag[data-tag="Sistema"]'),
  });
  await tag.locator('.opblock-tag').click();
  const operation = tag.locator('.opblock').filter({
    has: page.locator('.opblock-summary-path[data-path="/health/ready"]'),
  });
  await operation.locator('button.opblock-summary-control').click();
  await operation.getByRole('button', { name: 'Try it out' }).click();
  const [ready] = await Promise.all([
    page.waitForResponse(
      (response) => response.url() === `${origin}${readyPath}` && response.request().method() === 'GET',
    ),
    operation.getByRole('button', { name: 'Execute' }).click(),
  ]);
  assert.equal(ready.status(), 200);
  const { data } = await ready.json();
  assert.equal(data.status, 'ready');
  assert.equal(data.database, 'ok');
  await operation.locator('.live-responses-table').getByText('200', { exact: true }).waitFor();
  await operation
    .locator('.live-responses-table pre')
    .getByText(/"ready"/)
    .waitFor();
  assert.deepEqual(errors, []);

  mkdirSync(artifacts, { recursive: true });
  await operation.screenshot({ path: path.join(artifacts, 'swagger-operacion.png') });
  console.log(`Swagger renderizó la operación y mostró GET ${readyPath} · HTTP 200 · status ready`);
} finally {
  await browser.close();
}
