/**
 * Normalises a Kenyan mobile number to E.164: 0712…, 0110…, 712…, 254712… and +254712… all
 * become +254XXXXXXXXX. Returns null for anything else.
 */
export function normalizeKenyanPhone(input: string): string | null {
  const digits = input.replace(/[\s\-().]/g, '')
  const match = /^(?:\+?254|0)?([17]\d{8})$/.exec(digits)
  return match ? `+254${match[1]}` : null
}
