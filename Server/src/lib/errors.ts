/** An error whose message is safe to show to the person who made the request. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
    /** Messages for single form fields, keyed like validation errors ("items.1.fleetItemId"). */
    readonly fields?: Record<string, string>,
  ) {
    super(message)
  }
}
export const notFound = (what: string) => new HttpError(404, `${what} not found.`, 'NOT_FOUND')
export const conflict = (message: string, code = 'CONFLICT', fields?: Record<string, string>) => new HttpError(409, message, code, fields)
export const badRequest = (message: string, code = 'INVALID', fields?: Record<string, string>) => new HttpError(400, message, code, fields)
