import type { Terms } from '@/lib/types'

/** The full agreement. Clauses are numbered so either side can cite them. */
export default function TermsDocument({ terms, draft = false, headingLevel: Heading = 'h2' }: { terms: Terms; draft?: boolean; headingLevel?: 'h2' | 'h3' }) {
  return (
    <div className="max-w-[70ch] space-y-8">
      <p className="text-muted">Version {terms.version}{draft && ' (draft, not in force)'}, effective {terms.effectiveDate}</p>
      {terms.sections.map((section, s) => (
        <section key={section.heading}>
          <Heading className="title mb-3 break-after-avoid text-lg">{s + 1}. {section.heading}</Heading>
          <ol className="space-y-2.5">
            {section.clauses.map((clause, c) => (
              <li key={c} className="grid break-inside-avoid grid-cols-[2.5rem_1fr]">
                <span className="tabular text-muted">{s + 1}.{c + 1}</span>
                <span>{clause}</span>
              </li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  )
}
