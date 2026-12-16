import { config } from '../config'
import type { DeliveryResult } from './email'
import { normalizeKenyanPhone } from './phone'

/** Add a provider by implementing this and returning it from `selectProvider`. */
interface SmsProvider {
  send(to: string, message: string): Promise<DeliveryResult>
}

const consoleProvider: SmsProvider = {
  async send(to, message) {
    console.log(`[sms:console] to=${to} (${message.length} chars)\n  | ${message}`)
    return { status: 'LOGGED' }
  },
}

interface AfricasTalkingResponse {
  SMSMessageData?: { Message?: string; Recipients?: { statusCode: number; status: string }[] }
}

/** https://developers.africastalking.com/docs/sms/sending/bulk. Username "sandbox" uses the test environment. */
const africasTalking: SmsProvider = {
  async send(to, message) {
    const { username, apiKey, senderId } = config.sms
    const host = username === 'sandbox' ? 'api.sandbox.africastalking.com' : 'api.africastalking.com'
    const body = new URLSearchParams({ username: username!, to, message })
    if (senderId) body.set('from', senderId)
    const res = await fetch(`https://${host}/version1/messaging`, {
      method: 'POST',
      headers: { apiKey: apiKey!, 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body,
      signal: AbortSignal.timeout(10_000),
    })
    if (!res.ok) return { status: 'FAILED', error: `Africa's Talking HTTP ${res.status}: ${(await res.text()).slice(0, 200)}` }
    // A 201 only means the request was understood. Each recipient carries its own result (100-102 = accepted).
    const data = (await res.json()) as AfricasTalkingResponse
    const recipient = data.SMSMessageData?.Recipients?.[0]
    if (recipient && recipient.statusCode >= 100 && recipient.statusCode <= 102) return { status: 'SENT' }
    return { status: 'FAILED', error: recipient?.status ?? data.SMSMessageData?.Message ?? 'No recipient in response' }
  },
}

const selectProvider = (): SmsProvider => (config.sms.username && config.sms.apiKey ? africasTalking : consoleProvider)

/** Never throws. Accepts 07…, 01…, 254… or +254… numbers. */
export async function sendSms(to: string, message: string): Promise<DeliveryResult> {
  const phone = normalizeKenyanPhone(to)
  if (!phone) return { status: 'FAILED', error: `Not a Kenyan mobile number: ${to}` }
  try {
    return await selectProvider().send(phone, message)
  } catch (error) {
    return { status: 'FAILED', error: error instanceof Error ? error.message : String(error) }
  }
}
