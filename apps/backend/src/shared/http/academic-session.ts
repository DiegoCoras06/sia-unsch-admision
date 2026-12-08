import type { Request } from 'express';

export const ACADEMIC_COOKIE = '__Secure-sia-academic-dni';
export const academicSessionCookie = (req: Request): string | undefined => {
  const value: unknown = req.cookies?.[ACADEMIC_COOKIE];
  return typeof value === 'string' ? value : undefined;
};
