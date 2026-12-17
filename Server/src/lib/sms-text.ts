/** One SMS segment. One character more, and every message is billed as two. */
export const SMS_LIMIT = 160

const LOOKALIKES: Record<string, string> = {
  '\u00a0': ' ', '\u2018': "'", '\u2019': "'", '`': "'", '\u201c': '"', '\u201d': '"', '\u2013': '-', '\u2014': '-', '\u2026': '...', '\u00d7': 'x', '\u00b7': '-',
  // Plain ASCII, but these count as two characters each in an SMS.
  '[': '(', ']': ')', '{': '(', '}': ')', '|': '/', '\\': '/', '^': ' ', '~': '-',
}

/**
 * Plain characters that cost one each in the standard SMS alphabet (GSM-7). A single curly quote or long dash
 * anywhere would cut the limit to 70, and names are typed by staff and clients. Accents are dropped: Café -> Cafe.
 */
export const plain = (text: string) =>
  text.replace(/[^\x20-\x7e]|[[\]{}|\\^~`]/g, (c) => LOOKALIKES[c] ?? c.normalize('NFD').replace(/[^\x20-\x7e]/g, '')).replace(/ {2,}/g, ' ').trim()

/** Shortens a name at a word: "Highlands Roads and Civil Works Ltd" -> "Highlands Roads and.." */
export function cut(text: string, most: number): string {
  const words = plain(text)
  if (words.length <= most) return words
  const start = words.slice(0, most - 2)
  const space = start.lastIndexOf(' ')
  return `${(space > most / 2 ? start.slice(0, space) : start).replace(/[\s,.;:-]+$/, '')}..`
}

/** Builds a text around a machine name, and shortens only the name, only as much as it takes to fit one segment. */
export function fit(write: (name: string) => string, name: string): string {
  for (let most = 40; most >= 8; most--) {
    const text = plain(write(cut(name, most)))
    if (text.length <= SMS_LIMIT) return text
  }
  return plain(write(cut(name, 8)))
}
