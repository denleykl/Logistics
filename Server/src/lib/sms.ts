import twilio from 'twilio'

/**
 * SMS provider is chosen from whichever credentials are present:
 *   1. Africa's Talking  (AT_USERNAME + AT_API_KEY)   <- best delivery/price in Kenya
 *   2. Twilio            (TWILIO_*)
 *   3. Neither           -> logs to the console so local development never breaks
 */
const hasAfricasTalking = Boolean(process.env.AT_USERNAME && process.env.AT_API_KEY)
const hasTwilio = Boolean(
  process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_FROM_NUMBER,
)
const twilioClient = hasTwilio ? twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN) : null

interface SendSmsInput {
  to: string // E.164, e.g. +254712345678
  body: string
}

async function sendViaAfricasTalking({ to, body }: SendSmsInput) {
  // Username "sandbox" uses Africa's Talking's sandbox environment.
  const host = process.env.AT_USERNAME === 'sandbox' ? 'api.sandbox.africastalking.com' : 'api.africastalking.com'
  const params = new URLSearchParams({ username: process.env.AT_USERNAME!, to, message: body })
  if (process.env.AT_SENDER_ID) params.set('from', process.env.AT_SENDER_ID)

  const res = await fetch(`https://${host}/version1/messaging`, {
    method: 'POST',
    headers: {
      apiKey: process.env.AT_API_KEY!,
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: params,
  })
  if (!res.ok) {
    console.error(`Africa's Talking SMS failed (${res.status}):`, await res.text())
  }
}

/** Never throws: a failed SMS must not fail the request that triggered it. */
export async function sendSms(input: SendSmsInput) {
  try {
    if (hasAfricasTalking) return await sendViaAfricasTalking(input)
    if (twilioClient) {
      await twilioClient.messages.create({ to: input.to, from: process.env.TWILIO_FROM_NUMBER, body: input.body })
      return
    }
    console.log(`[sms:dev] to=${input.to} body="${input.body}"`)
  } catch (err) {
    console.error('Failed to send SMS:', err)
  }
}
