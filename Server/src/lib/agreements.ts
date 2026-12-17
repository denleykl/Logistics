import type { AgreementVersion } from '@prisma/client'
import { config } from '../config'
import { rules } from '../settings'
import { hashOf, readAgreementFiles, type Terms } from './agreement-files'
import { prisma } from './prisma'

/**
 * Where the Dry-Lease Agreement comes from.
 *
 * Wording is written in content/agreements/, one complete file per version. The first time a version goes
 * live its full text is copied to the AgreementVersion table, which the database never lets anyone change
 * or delete. Clients are shown that stored copy, and each booking points to the one it accepted.
 * A file that is not in the table yet is a draft and can still be edited freely.
 */

/** The files and the stored agreements disagree. The server must not take bookings until a person has looked. */
export class AgreementError extends Error {}

const termsOf = ({ version, effectiveDate, summary, sections }: AgreementVersion): Terms => ({
  version, effectiveDate, summary: summary as unknown as Terms['summary'], sections: sections as unknown as Terms['sections'],
})

/** Checks every stored agreement against its file, puts the live one in the table if it is new, and returns it. */
export async function checkAgreements(liveVersion = rules.liveAgreement, folder = config.agreementsDir): Promise<Terms> {
  const files = readAgreementFiles(folder)
  const stored = new Map((await prisma.agreementVersion.findMany()).map((row) => [row.version, row]))

  for (const [version, row] of stored) {
    if (hashOf(termsOf(row)) !== row.contentHash) throw new AgreementError(`The stored text of ${version} is not what was saved when it went live. Someone has changed the database directly. Restore it from a backup.`)
  }
  for (const { version, file, problem } of files) {
    const row = stored.get(version)
    if (row ? !file || hashOf(file.terms) !== row.contentHash : version === liveVersion && !file) {
      throw new AgreementError(
        row
          ? `${version} went live on ${row.publishedAt.toISOString().slice(0, 10)}, so its wording is locked, but content/agreements/${version}.md has changed since.${problem ? ` (${problem})` : ''}\n  1. Copy your new wording into a new file with a new version name.\n  2. Put ${version}.md back as it was. If you have not committed the change, run: git checkout -- Server/content/agreements/${version}.md\n  3. When the new version is approved, set liveAgreement in content/rules.ts to its name.`
          : `The live agreement cannot be read. ${problem}`,
      )
    }
    if (problem && !row) console.warn(`[agreements] The draft cannot be read yet. ${problem}`)
  }

  const live = stored.get(liveVersion)
  if (live) return termsOf(live)
  const draft = files.find((f) => f.version === liveVersion)?.file
  if (!draft) {
    const known = [...new Set([...files.map((f) => f.version), ...stored.keys()])]
    throw new AgreementError(`liveAgreement in content/rules.ts is "${liveVersion}", but the versions are ${known.join(', ') || 'none'}.`)
  }
  const { effectiveDate, summary, sections } = draft.terms
  // Two servers may start together. Whoever is second keeps the first one's copy, after checking that it is the same.
  await prisma.agreementVersion.createMany({ data: [{ version: liveVersion, effectiveDate, summary, sections, contentHash: hashOf(draft.terms) }], skipDuplicates: true })
  const saved = await prisma.agreementVersion.findUniqueOrThrow({ where: { version: liveVersion } })
  if (saved.contentHash !== hashOf(draft.terms)) throw new AgreementError(`Another server has just put a different text of ${liveVersion} in force. Check that both run the same files.`)
  console.log(`[agreements] ${liveVersion} is now in force. Its wording is saved and locked.`)
  return termsOf(saved)
}

let checked: Promise<Terms> | null = null
/** The agreement new clients accept. Checked once, and again on the next request if the database could not be reached. */
export function liveAgreement(): Promise<Terms> {
  checked ??= checkAgreements().catch((error) => {
    checked = null
    throw error
  })
  return checked
}

/** The agreement a booking accepted. Null if it was never recorded or is not stored. Never another version in its place. */
export async function acceptedAgreement(version: string | null): Promise<Terms | null> {
  const row = version === null ? null : await prisma.agreementVersion.findUnique({ where: { version } })
  return row && termsOf(row)
}

/** For staff: the newest file, live or draft. */
export function newestAgreement() {
  return readAgreementFiles(config.agreementsDir).at(-1)
}
