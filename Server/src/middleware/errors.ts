import { Prisma } from '@prisma/client'
import type { NextFunction, Request, Response } from 'express'
import { ZodError } from 'zod'
import { AgreementError } from '../lib/agreements'
import { HttpError } from '../lib/errors'

/** Walks `cause` and driver-adapter wrappers looking for a low-level network error code. */
function networkCode(error: unknown, depth = 0): string | null {
  if (!error || typeof error !== 'object' || depth > 5) return null
  const e = error as { code?: unknown; cause?: unknown; errors?: unknown[]; message?: string }
  if (typeof e.code === 'string' && /^(ECONNREFUSED|ENOTFOUND|ETIMEDOUT|EAI_AGAIN|ECONNRESET|ENETUNREACH|EHOSTUNREACH|P1000|P1001|P1002|P1017)$/.test(e.code)) return e.code
  if (/query read timeout|canceling statement due to/i.test(e.message ?? '')) return 'DB_SLOW'
  if (/connection terminated|timeout exceeded when trying to connect|can't reach database/i.test(e.message ?? '')) return 'DB_TIMEOUT'
  return networkCode(e.cause, depth + 1) ?? networkCode(e.errors?.[0], depth + 1)
}

export interface DescribedError {
  status: number
  body: { error: string; code?: string; fields?: Record<string, string> }
  log: boolean
}

export function describeError(error: unknown): DescribedError {
  if (error instanceof HttpError) return { status: error.status, body: { error: error.message, code: error.code, fields: error.fields }, log: false }
  if (error instanceof AgreementError) return { status: 503, body: { error: 'We cannot take new requests for a moment. Please try again later, or call us.', code: 'AGREEMENT_CHANGED' }, log: true }
  if (error instanceof ZodError) {
    const fields: Record<string, string> = {}
    for (const issue of error.issues) fields[issue.path.join('.') || 'form'] ??= issue.message
    return { status: 400, body: { error: Object.values(fields)[0] ?? 'Check the form.', code: 'INVALID', fields }, log: false }
  }
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2002') return { status: 409, body: { error: 'That value is already in use.', code: 'DUPLICATE' }, log: false }
    if (error.code === 'P2025') return { status: 404, body: { error: 'Record not found.', code: 'NOT_FOUND' }, log: false }
    if (error.code === 'P2021' || error.code === 'P2022') {
      return { status: 503, body: { error: 'The database is missing a table or column this version needs. Run `npm run db:doctor` in Server/.', code: 'SCHEMA_OUT_OF_DATE' }, log: true }
    }
  }
  // The files are newer than the database code that Prisma generates from schema.prisma. `npm run dev` makes it again when it starts.
  if (error instanceof Prisma.PrismaClientValidationError && /Unknown (field|argument)/.test(error.message)) {
    return { status: 503, body: { error: 'The server is still using database code from before the last update. Stop it, then start it again with `npm run dev` in Server/.', code: 'RESTART_NEEDED' }, log: true }
  }
  const code = networkCode(error)
  if (code === 'DB_SLOW') {
    return { status: 503, body: { error: 'The database did not answer in time. It may be locked by an update that is still running. Try again in a minute.', code: 'DATABASE_SLOW' }, log: true }
  }
  if (code) {
    return { status: 503, body: { error: 'The API is running but cannot reach the database. Check DATABASE_URL in Server/.env.', code: 'DATABASE_UNREACHABLE' }, log: true }
  }
  // Malformed JSON, oversized bodies and similar, raised by express.json().
  const status = (error as { status?: unknown })?.status
  if (typeof status === 'number' && status >= 400 && status < 500) return { status, body: { error: 'The request could not be read.', code: 'INVALID' }, log: false }
  return { status: 500, body: { error: 'Something went wrong on our side. It has been logged.', code: 'INTERNAL' }, log: true }
}

/** Express 5 passes rejected async handlers here. */
export function errorHandler(error: unknown, req: Request, res: Response, _next: NextFunction) {
  const { status, body, log } = describeError(error)
  if (log) console.error(`[${req.method} ${req.path}]`, error)
  res.status(status).json(body)
}
