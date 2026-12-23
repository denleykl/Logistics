import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, beforeEach, test } from 'node:test'
import { fixSettings, migrate, query, resetDatabase } from './harness'

const FIXTURES = join(__dirname, 'fixtures/agreements')
let folder: string
let check: (live: string) => Promise<{ version: string; sections: { clauses: string[] }[] }>
const fileOf = (version: string) => join(folder, `${version}.md`)
const change = (version: string, from: string | RegExp, to: string, as = version) => writeFileSync(fileOf(as), readFileSync(fileOf(version), 'utf8').replace(from, to))
const stored = () => query<{ version: string; contentHash: string }>('SELECT version, "contentHash" FROM "AgreementVersion" ORDER BY version')

before(async () => {
  await fixSettings()
  const { checkAgreements } = await import('../src/lib/agreements')
  check = (live) => checkAgreements(live, folder)
})
beforeEach(async () => {
  await resetDatabase()
  await migrate()
  if (folder) rmSync(folder, { recursive: true })
  folder = mkdtempSync(join(tmpdir(), 'agreements-'))
  cpSync(FIXTURES, folder, { recursive: true })
})
after(async () => {
  rmSync(folder, { recursive: true })
  await (await import('../src/lib/prisma')).prisma.$disconnect()
})

test('an agreement is saved the first time it goes live, and only then', async () => {
  assert.deepEqual(await stored(), [])
  const live = await check('DL-2026.2')
  assert.equal(live.version, 'DL-2026.2')
  assert.deepEqual((await stored()).map((r) => r.version), ['DL-2026.2'])
  assert.deepEqual(await Promise.all([check('DL-2026.2'), check('DL-2026.2')]), [live, live])
  await Promise.all([check('DL-2026.3'), check('DL-2026.3')])
  assert.deepEqual((await stored()).map((r) => r.version), ['DL-2026.2', 'DL-2026.3'])
})

test('changing the file of a live agreement stops the server, and a new version name fixes it', async () => {
  await check('DL-2026.2')
  change('DL-2026.2', 'a recognised plant operator certificate', 'any plant operator certificate')
  await assert.rejects(check('DL-2026.2'), /DL-2026\.2 went live on .* its wording is locked[\s\S]*new version name/)
  // Also when a newer version has taken over, because clients have still accepted the old one.
  await assert.rejects(check('DL-2026.3'), /DL-2026\.2 went live/)

  cpSync(fileOf('DL-2026.2'), fileOf('DL-2026.4'))
  cpSync(join(FIXTURES, 'DL-2026.2.md'), fileOf('DL-2026.2'))
  const live = await check('DL-2026.4')
  assert.match(JSON.stringify(live), /any plant operator certificate/)
  assert.deepEqual((await stored()).map((r) => r.version), ['DL-2026.2', 'DL-2026.4'])
})

test('drafts can change freely, and line endings are not wording', async () => {
  const first = await check('DL-2026.2')
  change('DL-2026.3', 'one thirtieth', 'one twenty-sixth')
  writeFileSync(fileOf('DL-2026.2'), readFileSync(fileOf('DL-2026.2'), 'utf8').replace(/\n/g, '\r\n') + '\r\n\r\n')
  assert.deepEqual(await check('DL-2026.2'), first)
  // A half-written draft is not a reason to stop taking bookings. Going live with it is.
  change('DL-2026.3', /^5\.3 /m, '5.9 ')
  const warn = console.warn
  console.warn = () => {}
  await check('DL-2026.2').finally(() => (console.warn = warn))
  await assert.rejects(check('DL-2026.3'), /DL-2026\.3\.md, line \d+: This clause should be number 5\.3/)
  await assert.rejects(check('DL-2020.1'), /liveAgreement in content\/rules\.ts is "DL-2020\.1", but the versions are DL-2026\.1, DL-2026\.2, DL-2026\.3/)
})

test('the database refuses to change or remove a locked agreement', async () => {
  await check('DL-2026.2')
  const before = await query('SELECT * FROM "AgreementVersion"')
  for (const sql of [
    `UPDATE "AgreementVersion" SET "sections" = '[]'`,
    `UPDATE "AgreementVersion" SET "version" = 'DL-2026.9'`,
    `DELETE FROM "AgreementVersion" WHERE "version" = 'DL-2026.2'`,
    `TRUNCATE "AgreementVersion" CASCADE`,
  ]) await assert.rejects(query(sql), /Agreement versions are locked/, sql)
  assert.deepEqual(await query('SELECT * FROM "AgreementVersion"'), before)

  // Someone with full control of the database can still get past the lock. The next start notices.
  await query(`ALTER TABLE "AgreementVersion" DISABLE TRIGGER USER; UPDATE "AgreementVersion" SET "effectiveDate" = 'yesterday'; ALTER TABLE "AgreementVersion" ENABLE TRIGGER USER`)
  await assert.rejects(check('DL-2026.2'), /stored text of DL-2026\.2 is not what was saved/)
})

test('a layout mistake is reported with its line, and nothing is dropped quietly', async () => {
  const { parseAgreement } = await import('../src/lib/agreement-files')
  const good = 'Effective: today\n\n# Summary\n\n## Short\nPlain\nwords.\n\n# Agreement\n\n## 1. The lease\n\n1.1 First clause,\ncontinued.\n1.2 Second clause.\n'
  const { terms } = parseAgreement('X', good)
  assert.deepEqual([terms.summary[0].text, terms.sections[0].clauses], ['Plain words.', ['First clause, continued.', 'Second clause.']])
  for (const [from, to, message] of [
    ['1.2', '1.3', /line 15: This clause should be number 1\.2/],
    ['## 1.', '## 2.', /line 11: This section should be number 1/],
    ['# Agreement', '# Agrement', /line 9: "Agrement" is not a part/],
    ['1.1 First', 'First', /line 13: This line does not fit/],
    ['Effective: today', '', /needs the "Effective:" line/],
  ] as const) assert.throws(() => parseAgreement('X', good.replace(from, to)), message)
})

test('the real server process refuses to start, and says why', async () => {
  await check('DL-2026.2')
  change('DL-2026.2', 'The Lessor maintains', 'The Lessor may maintain')
  const run = spawnSync(process.execPath, ['--import', 'tsx', 'src/index.ts'], { cwd: join(__dirname, '..'), env: { ...process.env, AGREEMENTS_DIR: folder, PORT: '4999' }, encoding: 'utf8', timeout: 30_000 })
  assert.equal(run.status, 1)
  assert.match(run.stderr, /The server cannot start\. DL-2026\.2 went live/)
  assert.ok(!run.stdout.includes('API listening'))
})

test('the agreements in content/agreements can all be read', async () => {
  const { readAgreementFiles, hashOf } = await import('../src/lib/agreement-files')
  const files = readAgreementFiles(join(__dirname, '../content/agreements'))
  assert.ok(files.length)
  assert.deepEqual(files.filter((f) => f.problem), [])
  // DL-2026.2 is locked in production DB and must never be modified.
  const locked = files.find((f) => f.version === 'DL-2026.2')?.file?.terms
  assert.ok(locked)
  assert.equal(hashOf(locked), '03706a01b2d70688a590cd8b6c4afed57df7cb1de2cd21dba8d8b64def7fe6b1')
})
