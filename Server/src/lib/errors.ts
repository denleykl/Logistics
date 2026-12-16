/** An error whose message is safe to show to the person who made the request. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
  ) {
    super(message)
  }
}
export const notFound = (what: string) => new HttpError(404, `${what} not found.`, 'NOT_FOUND')
export const conflict = (message: string, code = 'CONFLICT') => new HttpError(409, message, code)
export const badRequest = (message: string, code = 'INVALID') => new HttpError(400, message, code)
