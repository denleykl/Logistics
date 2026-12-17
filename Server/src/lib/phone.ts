/**
 * Normalises a Kenyan mobile number to E.164: 0712…, 0110…, 712…, 254712… and +254712… all
 * become +254XXXXXXXXX. Returns null for anything else.
 */
export function normalizeKenyanPhone(input: string): string | null {
  const digits = input.replace(/[\s\-().]/g, '')
  const match = /^(?:\+?254|0)?([17]\d{8})$/.exec(digits)
  return match ? `+254${match[1]}` : null
}

/** Our SMS reach Kenyan numbers only. Everyone else hears from us by email. */
export const isKenyan = (phone: string) => phone.startsWith('+254')

/** For clients and callers from anywhere: Kenyan formats as above, or +<country code>. */
export function normalizeAnyPhone(input: string): string | null {
  const kenyan = normalizeKenyanPhone(input)
  if (kenyan) return kenyan
  const digits = input.replace(/[\s\-().]/g, '').replace(/^00/, '+')
  return /^\+[1-9]\d{7,14}$/.test(digits) && !digits.startsWith('+254') ? digits : null
}
