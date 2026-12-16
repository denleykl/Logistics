/**
 * Normalises Kenyan phone numbers to E.164 (+2547XXXXXXXX / +2541XXXXXXXX), which is
 * what both Africa's Talking and Twilio require. Other international numbers that are
 * already in +E.164 form are passed through. Returns null if the input isn't usable.
 */
export function normalizePhone(input: string): string | null {
  const raw = input.replace(/[\s\-().]/g, '')
  if (/^\+\d{8,15}$/.test(raw)) return raw
  if (/^254[17]\d{8}$/.test(raw)) return `+${raw}`
  if (/^0[17]\d{8}$/.test(raw)) return `+254${raw.slice(1)}`
  if (/^[17]\d{8}$/.test(raw)) return `+254${raw}`
  return null
}
