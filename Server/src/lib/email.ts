import { Resend } from 'resend'

const resend = process.env.RESEND_API_KEY ? new Resend(process.env.RESEND_API_KEY) : null

interface SendEmailInput {
  to: string
  subject: string
  html: string
}

/**
 * Sends an email via Resend. If RESEND_API_KEY isn't set (e.g. in local dev
 * before you've signed up), it logs to the console instead of crashing —
 * so you can build and test the rest of the flow without a real key yet.
 */
export async function sendEmail({ to, subject, html }: SendEmailInput) {
  if (!resend) {
    console.log(`[email:dev] to=${to} subject="${subject}"`)
    console.log(html)
    return true
  }

  try {
    const result = await resend.emails.send({
      from: process.env.EMAIL_FROM ?? 'Logistics <dispatch@yourdomain.com>',
      to,
      subject,
      html,
    })
    if (result.error) {
      console.error('Failed to send email:', result.error)
      return false
    }
    return true
  } catch (err) {
    console.error('Failed to send email:', err)
    return false
  }
}
