import type { Business, Copy, Rules } from '../settings'

const NUMBERS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve']
/** 3 -> "three", and 18 -> "18". */
export const inWords = (n: number) => NUMBERS[n] ?? String(n)
/** "three" or "3" -> 3 */
export const fromWords = (word: string) => (NUMBERS.includes(word) ? NUMBERS.indexOf(word) : Number(word))
export const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** What each {word} in content/copy.ts stands for today. */
function wordsFor({ delivery, labels }: Copy, business: Business, rules: Rules): Record<string, string> {
  const types = Object.values(labels.machineTypes).map((t) => t.toLowerCase())
  return {
    name: business.name, town: business.town, region: business.region,
    serviceInterval: `${rules.serviceIntervalHours}-hour`,
    shortestHire: `${inWords(rules.minHireMonths)} ${rules.minHireMonths === 1 ? 'month' : 'months'}`,
    delivery: delivery[rules.deliveryBasis].term,
    machineTypes: `${types.slice(0, -1).join(', ')} and ${types.at(-1)}`,
  }
}
const KNOWN = ['name', 'town', 'region', 'serviceInterval', 'shortestHire', 'delivery', 'machineTypes']
const uncapitalise = (s: string) => s.charAt(0).toLowerCase() + s.slice(1)

/** Words in braces that nothing would fill, usually a spelling mistake. Visitors must never see one. */
export const unknownWords = (copy: Copy) => [...new Set([...JSON.stringify(copy).matchAll(/\{([^{}"]*)\}/g)].map((m) => m[1]).filter((w) => !KNOWN.includes(uncapitalise(w))))]

/** A { ONE_WAY, ROUND_TRIP } pair of sentences becomes the one that applies. */
type Filled<T> = T extends string ? string : T extends { ONE_WAY: string; ROUND_TRIP: string } ? string : T extends (infer U)[] ? Filled<U>[] : T extends object ? { [K in keyof T]: Filled<T[K]> } : T

/** The text as visitors read it: every {word} filled in, and one sentence where two were given. */
export function fillCopy(copy: Copy, business: Business, rules: Rules): Filled<Copy> {
  const words = wordsFor(copy, business, rules)
  const fill = (value: unknown): unknown => {
    if (typeof value === 'string') return value.replace(/\{([A-Za-z]+)\}/g, (_, w: string) => words[w] ?? capitalise(words[uncapitalise(w)] ?? ''))
    if (Array.isArray(value)) return value.map(fill)
    if (value && typeof value === 'object') {
      if ('ONE_WAY' in value && typeof value.ONE_WAY === 'string') return fill((value as Record<string, unknown>)[rules.deliveryBasis])
      return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, fill(inner)]))
    }
    return value
  }
  return fill(copy) as Filled<Copy>
}
