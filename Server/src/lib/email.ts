import { Resend } from 'resend'
import { config } from '../config'
import { business } from '../settings'

export type DeliveryResult = { status: 'SENT' | 'LOGGED' } | { status: 'FAILED'; error: string }

const resend = config.email.resendApiKey ? new Resend(config.email.resendApiKey) : null
const from = config.email.from.includes('<') ? config.email.from : `${business.name} <${config.email.from}>`
const TIMEOUT_MS = 10_000

/** Never throws. Without RESEND_API_KEY the message is written to the console instead. */
export async function sendEmail(input: { to: string; subject: string; html: string; text: string }): Promise<DeliveryResult> {
  if (!resend) {
    console.log(`\n[email:console] to=${input.to}\n  subject: ${input.subject}\n${input.text.replace(/^/gm, '  | ')}\n`)
    return { status: 'LOGGED' }
  }
  try {
    const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Resend timed out')), TIMEOUT_MS).unref())
    const result = await Promise.race([resend.emails.send({ from, ...input }), timeout])
    return result.error ? { status: 'FAILED', error: result.error.message } : { status: 'SENT' }
  } catch (error) {
    return { status: 'FAILED', error: error instanceof Error ? error.message : String(error) }
  }
}
