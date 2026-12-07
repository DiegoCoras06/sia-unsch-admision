import { Router } from 'express';
import { z } from 'zod';
import { notFound } from '../../../shared/http/errors.js';
import { handle } from '../../../shared/http/middleware.js';
import { parse } from '../../../shared/http/validate.js';
import type { RateLimiter } from '../../../shared/rate-limit/rate-limiter.js';

export const IDENTITY_QUOTA_PATH = '/internal/identity/quota';
const query = z.strictObject({ phase: z.enum(['start', 'lookup']) });

export function identityQuotaRoutes(trusted: () => boolean, limiter: RateLimiter, dailyBudget: number) {
  const router = Router();
  router.post(
    IDENTITY_QUOTA_PATH,
    handle(async (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      if (!trusted()) throw notFound();
      const { phase } = parse(query, req.body);
      if (phase === 'start') {
        await limiter.consume('identity-start:hourly-total', 30, 3600);
      } else {
        await limiter.consume('identity-lookup:daily-total', dailyBudget, 86400);
      }
      res.sendStatus(204);
    }),
  );
  return router;
}
