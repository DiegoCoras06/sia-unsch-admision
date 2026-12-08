/**
 * Swagger UI de la API (Sprint 2).
 *
 * - `/api/docs`: la página interactiva para ver y probar cada operación (botón «Authorize» para el token del panel).
 * - `/api/openapi.json`: el contrato OpenAPI 3.1 completo, para importarlo en Postman u otras herramientas.
 *
 * El contrato (`openapi.json`, en esta misma carpeta) se regenera con `npm run openapi -w @sia/backend`.
 */
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Express, RequestHandler } from 'express';
import swaggerUi from 'swagger-ui-express';

const contrato = path.join(path.dirname(fileURLToPath(import.meta.url)), 'openapi.json');

export function montarSwagger(app: Express, options: { pilot?: boolean } = {}): void {
  if (!existsSync(contrato)) return;
  const openapi = JSON.parse(readFileSync(contrato, 'utf8')) as Record<string, unknown>;
  const swaggerOptions = { docExpansion: 'none', filter: true, persistAuthorization: true, tagsSorter: 'alpha' };
  const uiOptions = { customSiteTitle: 'SIA-UNSCH: documentación de la API', swaggerOptions };
  app.get('/api/openapi.json', (_req, res) => {
    res.json(openapi);
  });
  const standardPage = swaggerUi.setup(openapi, uiOptions);
  if (options.pilot) {
    // The pilot limits Lambda concurrency. Serve the three Swagger scripts in one request.
    const page = swaggerUi.generateHTML(openapi, { ...uiOptions, customfavIcon: 'data:,' });
    const html = page.replace(/<script src="\.\/swagger-ui-bundle\.js"> <\/script>\s*<script src="\.\/swagger-ui-standalone-preset\.js"> <\/script>\s*<script src="\.\/swagger-ui-init\.js"> <\/script>/,
      '<script src="./swagger-ui-pilot.js" defer></script>');
    let bundle: string | undefined;
    app.get('/api/docs/swagger-ui-pilot.js', (_req, res) => {
      if (!bundle) {
        const require = createRequire(import.meta.url);
        const directory = path.dirname(require.resolve('swagger-ui-dist/package.json'));
        const bootstrap = `window.ui = SwaggerUIBundle({
          ...${JSON.stringify(swaggerOptions)}, spec: ${JSON.stringify(openapi)}, dom_id: '#swagger-ui',
          presets: [SwaggerUIBundle.presets.apis, SwaggerUIStandalonePreset],
          plugins: [SwaggerUIBundle.plugins.DownloadUrl], layout: 'StandaloneLayout'
        });`;
        bundle = [readFileSync(path.join(directory, 'swagger-ui-bundle.js'), 'utf8'),
          readFileSync(path.join(directory, 'swagger-ui-standalone-preset.js'), 'utf8'), bootstrap].join('\n;\n');
      }
      res.type('application/javascript').send(bundle);
    });
    const pilotPage: RequestHandler = (_req, res) => {
      res.type('html').send(html);
    };
    app.use('/api/docs', swaggerUi.serve, pilotPage);
    return;
  }
  app.use(
    '/api/docs',
    swaggerUi.serve,
    standardPage,
  );
}
