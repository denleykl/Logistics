/** Kenya is UTC+3 all year, so calendar arithmetic is done on a fixed offset. */
const OFFSET_MS = 3 * 60 * 60 * 1000
export const DAY_MS = 24 * 60 * 60 * 1000

export const nairobiYear = (date = new Date()) => new Date(date.getTime() + OFFSET_MS).getUTCFullYear()

/** "2026-12-16" in Nairobi. */
export const nairobiDay = (date = new Date()) => new Date(date.getTime() + OFFSET_MS).toISOString().slice(0, 10)

/** Midnight in Nairobi at the start of a YYYY-MM-DD day, or null if it is not a real date. */
export function parseNairobiDay(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const date = new Date(`${value}T00:00:00+03:00`)
  return Number.isNaN(date.getTime()) || nairobiDay(date) !== value ? null : date
}

/** Adds calendar months in Nairobi time. 31 January + 1 month is 28 (or 29) February. */
export function addMonths(from: Date, months: number): Date {
  const local = new Date(from.getTime() + OFFSET_MS)
  const day = local.getUTCDate()
  local.setUTCDate(1)
  local.setUTCMonth(local.getUTCMonth() + months)
  const lastDay = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth() + 1, 0)).getUTCDate()
  local.setUTCDate(Math.min(day, lastDay))
  return new Date(local.getTime() - OFFSET_MS)
}

/** Kenya has no daylight saving, so a day is always 24 hours. */
export const addDays = (from: Date, days: number) => new Date(from.getTime() + days * DAY_MS)

/** Calendar days between two moments in Nairobi: Monday night to Tuesday morning is 1. */
export const daysBetween = (from: Date, to: Date) => Math.round((parseNairobiDay(nairobiDay(to))!.getTime() - parseNairobiDay(nairobiDay(from))!.getTime()) / DAY_MS)

/** Inclusive calendar days in Nairobi: Monday to Monday is 1; Monday to Wednesday is 3. */
export const inclusiveDays = (start: Date, end: Date) => daysBetween(start, end) + 1

/** End of a Nairobi calendar day (23:59:59.999 EAT). */
export const nairobiEndOfDay = (date: Date) => new Date(parseNairobiDay(nairobiDay(date))!.getTime() + DAY_MS - 1)

/** Inclusive end date (23:59:59.999 EAT on day D + (days - 1)) for a daily hire starting on Nairobi day D. */
export const addInclusiveDays = (start: Date, days: number) => nairobiEndOfDay(addDays(parseNairobiDay(nairobiDay(start))!, days - 1))

export const formatDate = (date: Date) =>
  date.toLocaleDateString('en-GB', { timeZone: 'Africa/Nairobi', day: 'numeric', month: 'long', year: 'numeric' })

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** For SMS, where every character counts: 28 Sep 2027 */
export const shortDate = (date: Date) => {
  const [year, month, day] = nairobiDay(date).split('-').map(Number)
  return `${day} ${MONTHS[month - 1]} ${year}`
}
/** 28 Sep 2026 12:30 EAT */
export const shortDateTime = (date: Date) => `${shortDate(date)} ${new Date(date.getTime() + OFFSET_MS).toISOString().slice(11, 16)} EAT`

export const formatDateTime = (date: Date) =>
  `${formatDate(date)}, ${date.toLocaleTimeString('en-GB', { timeZone: 'Africa/Nairobi', hour: '2-digit', minute: '2-digit' })} EAT`
