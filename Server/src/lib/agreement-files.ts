import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/** The wording of one version of the Dry-Lease Agreement. */
export interface Terms {
  version: string
  effectiveDate: string
  summary: { title: string; text: string }[]
  sections: { heading: string; clauses: string[] }[]
}
export interface AgreementFile {
  terms: Terms
  /** What is still open for the advocate. Shown to staff with a draft, and not part of the agreement. */
  questions: string[]
}

/**
 * Fingerprint of the wording itself, so line breaks and blank lines in the file do not matter and a
 * single changed word does.
 */
export const hashOf = ({ version, effectiveDate, summary, sections }: Terms) =>
  createHash('sha256')
    .update(JSON.stringify([version, effectiveDate, summary.map((s) => [s.title, s.text]), sections.map((s) => [s.heading, s.clauses])]))
    .digest('hex')

/** Reads the layout described in content/agreements/README.md. Anything it does not recognise is an error, so no clause is ever dropped quietly. */
export function parseAgreement(version: string, source: string): AgreementFile {
  const terms: Terms = { version, effectiveDate: '', summary: [], sections: [] }
  const questions: string[] = []
  let part = ''
  /** The paragraph being read, so that a long one may run over several lines. */
  let more: ((line: string) => void) | null = null

  source.replace(/^\uFEFF/, '').split(/\r?\n/).forEach((raw, index) => {
    const line = raw.trim()
    const fail = (problem: string): never => {
      throw new Error(`${version}.md, line ${index + 1}: ${problem}`)
    }
    if (!line) {
      more = null
      return
    }
    const section = terms.sections.at(-1)
    const effective = /^Effective:\s*(.+)$/.exec(line)
    const heading = /^(#+)\s+(.+)$/.exec(line)
    const clause = /^(\d+)\.(\d+)\s+(.+)$/.exec(line)
    if (heading) {
      more = null
      const [, level, title] = heading
      if (level === '#') {
        if (!['Summary', 'Agreement', 'Questions for the advocate'].includes(title)) fail(`"${title}" is not a part of an agreement. Use Summary, Agreement or Questions for the advocate.`)
        part = title
      } else if (level === '##' && part === 'Summary') terms.summary.push({ title, text: '' })
      else if (level === '##' && part === 'Agreement') {
        const numbered = /^(\d+)\.\s+(.+)$/.exec(title) ?? fail('Number this heading, like "## 1. The lease".')
        const expected = terms.sections.length + 1
        if (Number(numbered[1]) !== expected) fail(`This section should be number ${expected}.`)
        terms.sections.push({ heading: numbered[2], clauses: [] })
      } else fail('This heading is out of place.')
    } else if (more && !clause) more(line)
    else if (!part && effective) terms.effectiveDate = effective[1]
    else if (part === 'Agreement' && section && clause) {
      const { clauses } = section
      const expected = `${terms.sections.length}.${clauses.length + 1}`
      if (`${clause[1]}.${clause[2]}` !== expected) fail(`This clause should be number ${expected}.`)
      clauses.push(clause[3])
      more = (next) => void (clauses[clauses.length - 1] += ` ${next}`)
    } else if (part === 'Summary' && terms.summary.length && !terms.summary.at(-1)!.text) {
      const entry = terms.summary.at(-1)!
      entry.text = line
      more = (next) => void (entry.text += ` ${next}`)
    } else if (part === 'Questions for the advocate' && line.startsWith('- ')) questions.push(line.slice(2).trim())
    else fail('This line does not fit the layout. Every clause starts with its number, like "1.1".')
  })

  const missing = [
    !terms.effectiveDate && 'the "Effective:" line at the top',
    (!terms.summary.length || terms.summary.some((s) => !s.text)) && 'a summary, with text under every heading',
    (!terms.sections.length || terms.sections.some((s) => !s.clauses.length)) && 'clauses under every section',
  ].filter(Boolean)
  if (missing.length) throw new Error(`${version}.md needs ${missing.join(', and ')}.`)
  return { terms, questions }
}

const byVersion = new Intl.Collator('en', { numeric: true }).compare

/** Every agreement in the folder, oldest version first. A file that cannot be read comes back as its problem. */
export function readAgreementFiles(folder: string): { version: string; file: AgreementFile | null; problem: string | null }[] {
  const versions = readdirSync(folder).filter((name) => name.endsWith('.md') && name !== 'README.md').map((name) => name.slice(0, -3)).sort(byVersion)
  return versions.map((version) => {
    try {
      return { version, file: parseAgreement(version, readFileSync(join(folder, `${version}.md`), 'utf8')), problem: null }
    } catch (error) {
      return { version, file: null, problem: (error as Error).message }
    }
  })
}
