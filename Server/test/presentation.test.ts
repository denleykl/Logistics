import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { before, beforeEach, test } from 'node:test'
import { fixSettings } from './harness'

type Settings = typeof import('../src/settings')
type Copy = Settings['copy']
let settings: Settings
/** The text in content/copy.ts as it is today. The tests on it hold for any text a company may put there. */
let written: Copy
before(async () => {
  settings = await import('../src/settings')
  written = structuredClone(settings.copy)
})
beforeEach(async () => {
  await fixSettings()
  settings.copy.home = structuredClone(written.home)
  settings.copy.fleet = structuredClone(written.fleet)
})

const textsIn = (value: unknown): string[] => (typeof value === 'string' ? [value] : value && typeof value === 'object' ? Object.values(value).flatMap(textsIn) : [])
/** Everything the website is told to say. */
const said = () => {
  const { copy, delivery, labels } = settings.publicSite()
  return textsIn([copy, delivery, labels]).join('\n')
}

test('words in {braces} are filled in from the rules and the business details', () => {
  const { rules, business, copy } = settings
  copy.home.headline = '{Delivery} from {town}, {region}. {serviceInterval} service. At least {shortestHire}. {name}'
  copy.fleet.title = '{MachineTypes}'
  const now = () => settings.publicSite().copy
  assert.equal(now().home.headline, 'One-way delivery from Syokimau, Nairobi. 250-hour service. At least one month. Test Plant Hire')
  assert.equal(now().fleet.title, 'Pickups, cargo trucks, tippers, backhoe loaders and excavators')
  Object.assign(rules, { serviceIntervalHours: 500, minHireMonths: 3, deliveryBasis: 'ROUND_TRIP' })
  Object.assign(business, { name: 'Kilimo Hire', town: 'Eldoret', region: 'Uasin Gishu' })
  copy.labels.machineTypes.LIGHT_COMMERCIAL = 'Vans'
  assert.equal(now().home.headline, 'Delivery and collection from Eldoret, Uasin Gishu. 500-hour service. At least three months. Kilimo Hire')
  assert.match(now().fleet.title, /^Vans, /)
  rules.minHireMonths = 18
  assert.match(now().home.headline, /At least 18 months/)
})

test('no page has a place, a number or a kind of delivery typed in that should follow the settings', () => {
  const { rules, business } = settings
  assert.ok(!/[{}]/.test(said()), 'no {word} is left unfilled')
  assert.ok(!/delivery and collection/i.test(said()))
  Object.assign(rules, { serviceIntervalHours: 777, minHireMonths: 5, deliveryBasis: 'ROUND_TRIP' })
  Object.assign(business, { name: 'Zed', town: 'Zedtown', region: 'Zedland' })
  const now = said()
  assert.ok(!/[{}]/.test(now))
  assert.ok(!/\b\d+-hour/.test(now.replaceAll('777-hour', '')))
  assert.ok(!/one month\b|Syokimau|Nairobi/i.test(now))
  assert.ok(!/one-way|quoted separately/i.test(now))
  assert.deepEqual(settings.publicSite().delivery, { term: 'delivery and collection', note: null })
})

test('mistakes in copy.ts and brand.ts are named', async () => {
  const { brand } = settings
  const read = (change: (c: Record<string, any>, b: Record<string, any>) => void) => { // eslint-disable-line @typescript-eslint/no-explicit-any
    const [c, b] = [structuredClone(written), structuredClone(brand)]
    change(c, b)
    return settings.readPresentation(c, b)
  }
  assert.deepEqual(read(() => {}).problems, [])
  for (const [change, message] of [
    [(c) => (c.home.headline = 'Hire in {twon}'), /copy\.ts: \{twon\} is not one of the words/],
    [(c) => (c.home.headline = 'Hire in {service interval}'), /\{service interval\} is not one/],
    [(c) => (c.fleet.title = ''), /copy\.ts, fleet\.title: This needs some text/],
    [(c) => (c.home.steps[0].text = { ONE_WAY: 'x' }), /copy\.ts, home\.steps\.0\.text/],
    [(c) => c.labels.progress.pop(), /labels\.progress: A booking has exactly 6 steps/],
    [(c) => delete c.labels.statuses.PAID, /labels\.statuses\.PAID/],
    [(_, b) => (b.colours.accent = 'orange'), /brand\.ts, colours\.accent: Write the colour as #rrggbb/],
    [(_, b) => (b.mark.path = '"><script>'), /brand\.ts, mark\.path/],
  ] as [Parameters<typeof read>[0], RegExp][]) assert.match(read(change).problems.join('\n'), message)
  assert.match(read((_, b) => (b.colours.accentText = '#ffe9b0')).warnings.join('\n'), /"accentText" text on "white" is hard to read: 1\.\d to 1/)
})

test('an empty showcase shows nothing, and each part appears by itself', async () => {
  const { showcase } = await fixSettings()
  assert.deepEqual(settings.publicSite().showcase, { deployments: null, testimonials: null, yard: null })
  const part = settings.readShowcase({ ...showcase, deployments: [{ title: 'Trenching', place: 'Ruiru' }] })
  assert.deepEqual(part.problems, [])
  Object.assign(showcase, part.showcase)
  assert.deepEqual(settings.publicSite().showcase, { deployments: { title: showcase.deploymentsTitle, items: [{ title: 'Trenching', place: 'Ruiru', period: '', machine: '', photo: '' }] }, testimonials: null, yard: null })
  await fixSettings()
})

test('mistakes in showcase.ts are named, and only safe addresses are let through', async () => {
  const { showcase } = await fixSettings()
  const problems = (over: object) => settings.readShowcase({ ...showcase, ...over }).problems.join('\n')
  const job = (photo: string) => ({ deployments: [{ title: 'T', place: 'P', photo }] })
  for (const fine of ['', 'https://x.example/a%20b.jpg', '/showcase/jcb-ruiru.jpg', '/showcase/2026/a.b.webp']) assert.equal(problems(job(fine)), '', fine)
  for (const bad of ['http://x.example/a.jpg', 'javascript:alert(1)', '/showcase/../secret.jpg', '/showcase/my photo.jpg', 'showcase/a.jpg', '/other/a.jpg', '/showcase/a.pdf']) assert.match(problems(job(bad)), /showcase\.ts, deployments\.0\.photo: Use '\/showcase\/name\.jpg'/, bad)
  assert.match(problems({ testimonials: [{ name: 'A' }] }), /testimonials\.0\.quote/)
  assert.match(problems({ yard: [{ title: 'T', text: 'x', photos: '' }] }), /yard\.0: there is no setting called photos/)
  assert.match(problems({ machines: { 'KDA 1A': { year: 21 } } }), /machines\.KDA 1A\.year/)
  assert.deepEqual(Object.keys(settings.readShowcase({ ...showcase, machines: { ' kda  1a': {} } }).showcase.machines), ['KDA 1A'])
})

test('emails take every colour from brand.ts', async () => {
  const { renderHtml } = await import('../src/lib/notifications')
  const { brand } = settings
  const message = { subject: 's', heading: 'h', intro: ['i'], rows: [['a', 'b'] as [string, string]], total: ['t', '1'] as [string, string], action: { label: 'go', url: 'https://x.co' }, sms: '' }
  const coloursIn = (html: string) => new Set(html.match(/#[0-9a-f]{3,6}\b/gi))
  const known = new Set<string>([...Object.values(brand.colours), '#fff'])
  for (const c of coloursIn(renderHtml(message))) assert.ok(known.has(c), `${c} is not in brand.ts`)
  const before = brand.colours.accent
  brand.colours.accent = '#00aaff'
  try {
    const html = renderHtml(message)
    assert.ok(html.includes('#00aaff') && !html.includes(before))
  } finally {
    brand.colours.accent = before
  }
})

test('the website holds no copies of what is in content/', { skip: !existsSync(join(__dirname, '../../Client/src')) }, () => {
  const root = join(__dirname, '../../Client/src')
  const files = (readdirSync(root, { recursive: true }) as string[]).filter((f) => /\.(tsx?|css|svg)$/.test(f))
  for (const file of files) {
    const code = readFileSync(join(root, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replaceAll('Africa/Nairobi', '')
    assert.ok(!/Syokimau|Nairobi|\d+-hour|one-way|low-bed/i.test(code), `${file} has words that belong in Server/content/copy.ts`)
    assert.ok(!/#[0-9a-f]{6}\b|\brgba?\(\s*\d/i.test(code.replaceAll('#ffffff', '')), `${file} has a colour that belongs in Server/content/brand.ts`)
  }
})
