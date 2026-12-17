import type { Rules } from '../settings'
import type { Terms } from './agreement-files'
import { percent } from './pricing'

const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve']
const toNumber = (word: string) => (WORDS.includes(word) ? WORDS.indexOf(word) : Number(word))

/** Where the agreement states one of our rules, what it says there, and whether that still holds. */
const STATED: { says: RegExp; holds: (found: string, rules: Rules) => boolean; rule: (rules: Rules) => string }[] = [
  { says: /VAT at ([\d.]+)%/, holds: (found, r) => `${Number(found)}%` === percent(r.vatRate), rule: (r) => `vatRate is ${percent(r.vatRate)}` },
  { says: /minimum term is (\w+) months?/, holds: (found, r) => toNumber(found) === r.minHireMonths, rule: (r) => `minHireMonths is ${r.minHireMonths}` },
  { says: /(\d+)-hour engine/, holds: (found, r) => Number(found) === r.serviceIntervalHours, rule: (r) => `serviceIntervalHours is ${r.serviceIntervalHours}` },
  { says: /one (thirtieth) of/, holds: (_, r) => r.breakdownCreditDivisor === 30, rule: (r) => `breakdownCreditDivisor is ${r.breakdownCreditDivisor}` },
  { says: /Transport (to and from) the site/, holds: (_, r) => r.deliveryBasis === 'ROUND_TRIP', rule: (r) => `deliveryBasis is ${r.deliveryBasis}` },
]

/**
 * Rules that the agreement contradicts, for a person to sort out. It knows today's wording only, so a clause
 * written in other words is not noticed: it helps the person who changes a rule, and replaces nobody's reading.
 */
export function disagreements(terms: Terms, rules: Rules): string[] {
  return STATED.flatMap(({ says, holds, rule }) =>
    terms.sections.flatMap(({ clauses }, s) =>
      clauses.flatMap((clause, c) => {
        const found = says.exec(clause)
        return found && !holds(found[1], rules) ? [`${terms.version} clause ${s + 1}.${c + 1} says "${found[0]}", but in content/rules.ts ${rule(rules)}.`] : []
      }),
    ),
  )
}
