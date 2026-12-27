import assert from 'node:assert/strict'
import { after, before, test } from 'node:test'
import { migrate, query, resetDatabase, startApp } from './harness'

type App = Awaited<ReturnType<typeof startApp>>
let app: App
let adminAuth: Record<string, string>
let opsAuth: Record<string, string>
let finAuth: Record<string, string>
let adminId = ''

const ADMIN_EMAIL = 'admin@team-test.com'
const OPS_EMAIL = 'ops@team-test.com'
const FIN_EMAIL = 'fin@team-test.com'
const PASSWORD = 'correct-horse-battery'
const SAFE_KEYS = ['active', 'createdAt', 'email', 'id', 'name', 'role', 'updatedAt']

const login = async (email: string, password = PASSWORD) =>
  app.call('POST', '/api/auth/login', { email, password })

const bearer = (token: string) => ({ authorization: `Bearer ${token}` })

function assertSafeStaffObject(obj: Record<string, unknown>) {
  assert.deepEqual(Object.keys(obj).sort(), SAFE_KEYS)
  assert.equal('passwordHash' in obj, false)
  const raw = JSON.stringify(obj)
  assert.ok(!raw.includes('passwordHash'), 'passwordHash must never appear in API payload')
  assert.ok(!/\$2[aby]\$\d\d\$/.test(raw), 'bcrypt hash must never appear in API payload')
}

before(async () => {
  await resetDatabase()
  await migrate()
  app = await startApp()

  const { hashSync } = await import('bcryptjs')
  const hash = hashSync(PASSWORD, 4)
  await query(
    `INSERT INTO "StaffUser" (id, email, name, "passwordHash", role) VALUES
      ('adm1', $1, 'Primary Admin', $4, 'ADMIN'),
      ('ops1', $2, 'Initial Ops', $4, 'OPERATIONS'),
      ('fin1', $3, 'Initial Finance', $4, 'FINANCE')`,
    [ADMIN_EMAIL, OPS_EMAIL, FIN_EMAIL, hash],
  )
  adminId = 'adm1'

  adminAuth = bearer((await login(ADMIN_EMAIL)).body.token)
  opsAuth = bearer((await login(OPS_EMAIL)).body.token)
  finAuth = bearer((await login(FIN_EMAIL)).body.token)
})

after(async () => {
  await app.stop()
})

test('role isolation: only ADMIN can access /api/staff endpoints', async () => {
  const routes: [string, string, unknown?][] = [
    ['GET', '/api/staff'],
    ['POST', '/api/staff', { name: 'Blocked User', email: 'blocked@test.com', role: 'OPERATIONS', password: 'StrongPassword!1' }],
    ['PATCH', '/api/staff/ops1', { name: 'Renamed' }],
    ['POST', '/api/staff/ops1/reset-password', { password: 'NewStrongPassword!1' }],
  ]

  for (const [method, path, body] of routes) {
    assert.equal((await app.call(method, path, body)).status, 401, `${method} ${path} unauthenticated`)
    assert.equal((await app.call(method, path, body, opsAuth)).status, 403, `${method} ${path} operations`)
    assert.equal((await app.call(method, path, body, finAuth)).status, 403, `${method} ${path} finance`)
  }

  const list = await app.call('GET', '/api/staff', undefined, adminAuth)
  assert.equal(list.status, 200)
  assert.equal(list.body.summary.total, 3)
  assert.equal(list.body.summary.activeCount, 3)
  assert.equal(list.body.summary.adminCount, 1)
  for (const item of list.body.items) assertSafeStaffObject(item)
})

test('create, validation, normalization, and duplicate email guard', async () => {
  const badPw = await app.call(
    'POST',
    '/api/staff',
    { name: 'Short Pw', email: 'short@test.com', role: 'OPERATIONS', password: 'short' },
    adminAuth,
  )
  assert.equal(badPw.status, 400)

  const emptyPatch = await app.call('PATCH', '/api/staff/ops1', {}, adminAuth)
  assert.equal(emptyPatch.status, 400)

  const opsPw = 'OpsTempPass!2026'
  const createdOps = await app.call(
    'POST',
    '/api/staff',
    { name: 'Grace Operations', email: '  Grace.Ops@Test.COM  ', role: 'OPERATIONS', password: opsPw },
    adminAuth,
  )
  assert.equal(createdOps.status, 201, JSON.stringify(createdOps.body))
  assertSafeStaffObject(createdOps.body)
  assert.equal(createdOps.body.email, 'grace.ops@test.com')
  assert.equal(createdOps.body.role, 'OPERATIONS')
  assert.equal(createdOps.body.active, true)

  const finPw = 'FinTempPass!2026'
  const createdFin = await app.call(
    'POST',
    '/api/staff',
    { name: 'David Finance', email: 'david.fin@test.com', role: 'FINANCE', password: finPw },
    adminAuth,
  )
  assert.equal(createdFin.status, 201)
  assertSafeStaffObject(createdFin.body)

  const opsLogin = await login('grace.ops@test.com', opsPw)
  assert.equal(opsLogin.status, 200)
  assert.equal(opsLogin.body.passwordHash, undefined)
  assert.equal((await app.call('GET', '/api/bookings', undefined, bearer(opsLogin.body.token))).status, 200)
  assert.equal((await app.call('GET', '/api/reports/finance', undefined, bearer(opsLogin.body.token))).status, 403)

  const finLogin = await login('david.fin@test.com', finPw)
  assert.equal(finLogin.status, 200)
  assert.equal((await app.call('GET', '/api/reports/finance', undefined, bearer(finLogin.body.token))).status, 200)

  const dup = await app.call(
    'POST',
    '/api/staff',
    { name: 'Duplicate Grace', email: 'GRACE.OPS@TEST.COM', role: 'FINANCE', password: 'AnotherPassword!1' },
    adminAuth,
  )
  assert.equal(dup.status, 409)
  assert.equal(dup.body.code, 'EMAIL_TAKEN')
})

test('deactivation revokes existing token immediately and reactivation restores login', async () => {
  const created = await app.call(
    'POST',
    '/api/staff',
    { name: 'Temp Worker', email: 'temp@test.com', role: 'OPERATIONS', password: 'TempPassword!123' },
    adminAuth,
  )
  assert.equal(created.status, 201)
  const targetId = created.body.id as string

  const userLogin = await login('temp@test.com', 'TempPassword!123')
  assert.equal(userLogin.status, 200)
  const userAuth = bearer(userLogin.body.token)
  assert.equal((await app.call('GET', '/api/bookings', undefined, userAuth)).status, 200)

  const disabled = await app.call('PATCH', `/api/staff/${targetId}`, { active: false }, adminAuth)
  assert.equal(disabled.status, 200)
  assert.equal(disabled.body.active, false)
  assertSafeStaffObject(disabled.body)

  const nextCall = await app.call('GET', '/api/bookings', undefined, userAuth)
  assert.equal(nextCall.status, 401)
  assert.equal(nextCall.body.code, 'ACCOUNT_DISABLED')

  const disabledLogin = await login('temp@test.com', 'TempPassword!123')
  assert.equal(disabledLogin.status, 403)
  assert.equal(disabledLogin.body.code, 'ACCOUNT_DISABLED')

  const enabled = await app.call('PATCH', `/api/staff/${targetId}`, { active: true }, adminAuth)
  assert.equal(enabled.status, 200)
  assert.equal(enabled.body.active, true)

  const relogin = await login('temp@test.com', 'TempPassword!123')
  assert.equal(relogin.status, 200)
  assert.equal((await app.call('GET', '/api/bookings', undefined, bearer(relogin.body.token))).status, 200)
})

test('role change takes effect immediately on existing token', async () => {
  const created = await app.call(
    'POST',
    '/api/staff',
    { name: 'Switch Role', email: 'switch@test.com', role: 'FINANCE', password: 'SwitchPassword!123' },
    adminAuth,
  )
  assert.equal(created.status, 201)
  const targetId = created.body.id as string

  const token = (await login('switch@test.com', 'SwitchPassword!123')).body.token as string
  const existingAuth = bearer(token)
  assert.equal((await app.call('GET', '/api/reports/finance', undefined, existingAuth)).status, 200)

  const updated = await app.call('PATCH', `/api/staff/${targetId}`, { role: 'OPERATIONS' }, adminAuth)
  assert.equal(updated.status, 200)
  assert.equal(updated.body.role, 'OPERATIONS')
  assertSafeStaffObject(updated.body)

  assert.equal((await app.call('GET', '/api/reports/finance', undefined, existingAuth)).status, 403)
  assert.equal((await app.call('GET', '/api/bookings', undefined, existingAuth)).status, 200)
})

test('self-lockout and last-active-ADMIN guards', async () => {
  // Currently only 1 active ADMIN (adm1)
  const soleDeactivate = await app.call('PATCH', `/api/staff/${adminId}`, { active: false }, adminAuth)
  assert.equal(soleDeactivate.status, 409)
  assert.equal(soleDeactivate.body.code, 'LAST_ADMIN_REQUIRED')

  const soleDemote = await app.call('PATCH', `/api/staff/${adminId}`, { role: 'OPERATIONS' }, adminAuth)
  assert.equal(soleDemote.status, 409)
  assert.equal(soleDemote.body.code, 'LAST_ADMIN_REQUIRED')

  // Create a second active ADMIN
  const second = await app.call(
    'POST',
    '/api/staff',
    { name: 'Second Admin', email: 'admin2@team-test.com', role: 'ADMIN', password: 'SecondAdminPassword!1' },
    adminAuth,
  )
  assert.equal(second.status, 201)
  const secondId = second.body.id as string

  // With 2 active admins, self-lockout returns 400
  const selfDeactivate = await app.call('PATCH', `/api/staff/${adminId}`, { active: false }, adminAuth)
  assert.equal(selfDeactivate.status, 400)
  assert.equal(selfDeactivate.body.code, 'CANNOT_DEACTIVATE_SELF')

  const selfDemote = await app.call('PATCH', `/api/staff/${adminId}`, { role: 'FINANCE' }, adminAuth)
  assert.equal(selfDemote.status, 400)
  assert.equal(selfDemote.body.code, 'CANNOT_DEMOTE_SELF')

  // Can deactivate the other admin, leaving 1 active admin
  const deactivateOther = await app.call('PATCH', `/api/staff/${secondId}`, { active: false }, adminAuth)
  assert.equal(deactivateOther.status, 200)
  assert.equal(deactivateOther.body.active, false)

  const backToOne = await app.call('PATCH', `/api/staff/${adminId}`, { active: false }, adminAuth)
  assert.equal(backToOne.status, 409)
  assert.equal(backToOne.body.code, 'LAST_ADMIN_REQUIRED')

  // Reactivate and demote the other admin, leaving 1 active admin again
  assert.equal((await app.call('PATCH', `/api/staff/${secondId}`, { active: true }, adminAuth)).status, 200)
  const demoteOther = await app.call('PATCH', `/api/staff/${secondId}`, { role: 'OPERATIONS' }, adminAuth)
  assert.equal(demoteOther.status, 200)
  assert.equal(demoteOther.body.role, 'OPERATIONS')

  const stillOne = await app.call('PATCH', `/api/staff/${adminId}`, { role: 'OPERATIONS' }, adminAuth)
  assert.equal(stillOne.status, 409)
  assert.equal(stillOne.body.code, 'LAST_ADMIN_REQUIRED')
})

test('password reset invalidates prior sessions and updates credentials', async () => {
  const oldPw = 'OldResetPassword!123'
  const newPw = 'NewResetPassword!456'
  const created = await app.call(
    'POST',
    '/api/staff',
    { name: 'Reset Target', email: 'reset@test.com', role: 'OPERATIONS', password: oldPw },
    adminAuth,
  )
  assert.equal(created.status, 201)
  const targetId = created.body.id as string

  const oldToken = (await login('reset@test.com', oldPw)).body.token as string
  assert.equal((await app.call('GET', '/api/bookings', undefined, bearer(oldToken))).status, 200)

  const reset = await app.call('POST', `/api/staff/${targetId}/reset-password`, { password: newPw }, adminAuth)
  assert.equal(reset.status, 200)
  assert.deepEqual(reset.body, { ok: true })

  const revoked = await app.call('GET', '/api/bookings', undefined, bearer(oldToken))
  assert.equal(revoked.status, 401)
  assert.equal(revoked.body.code, 'SESSION_REVOKED')

  assert.equal((await login('reset@test.com', oldPw)).status, 401)
  const freshLogin = await login('reset@test.com', newPw)
  assert.equal(freshLogin.status, 200)
  assert.equal((await app.call('GET', '/api/bookings', undefined, bearer(freshLogin.body.token))).status, 200)

  // Also cover STAFF_UPDATED audit action on name change
  const renamed = await app.call('PATCH', `/api/staff/${targetId}`, { name: 'Reset Target Renamed' }, adminAuth)
  assert.equal(renamed.status, 200)
  assert.equal(renamed.body.name, 'Reset Target Renamed')
})

test('audit trail records staff actions with actor ID and no password leakage', async () => {
  const logs = await query<{ action: string; staffUserId: string; metadata: Record<string, unknown> | null }>(
    `SELECT "action", "staffUserId", "metadata" FROM "AuditLog" WHERE "action" LIKE 'STAFF_%' ORDER BY "createdAt" ASC`,
  )

  const actions = new Set(logs.map((l) => l.action))
  for (const expected of [
    'STAFF_CREATED',
    'STAFF_DISABLED',
    'STAFF_ENABLED',
    'STAFF_ROLE_CHANGED',
    'STAFF_UPDATED',
    'STAFF_PASSWORD_RESET',
  ]) {
    assert.ok(actions.has(expected), `missing audit action ${expected}`)
  }

  for (const log of logs) {
    assert.equal(log.staffUserId, adminId)
    const serialized = JSON.stringify(log.metadata ?? {})
    assert.ok(!/password/i.test(serialized), `password leaked in ${log.action}`)
    assert.ok(!/\$2[aby]\$\d\d\$/.test(serialized), `hash leaked in ${log.action}`)
    assert.ok(!serialized.includes('OldResetPassword!123'))
    assert.ok(!serialized.includes('NewResetPassword!456'))
    assert.ok(!serialized.includes('TempPassword!123'))
  }

  const roleChange = logs.find((l) => l.action === 'STAFF_ROLE_CHANGED' && l.metadata?.email === 'switch@test.com')
  assert.ok(roleChange)
  assert.equal(roleChange.metadata?.fromRole, 'FINANCE')
  assert.equal(roleChange.metadata?.toRole, 'OPERATIONS')
})
