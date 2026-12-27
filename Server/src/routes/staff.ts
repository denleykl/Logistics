import { Router } from 'express'
import { hashStaffPassword } from '../lib/auth'
import { badRequest, conflict, notFound } from '../lib/errors'
import { prisma } from '../lib/prisma'
import { createStaffSchema, resetStaffPasswordSchema, updateStaffSchema } from '../lib/validation'
import { requireAuth, requireRole, staffOf } from '../middleware/requireAuth'

const router = Router()
router.use(requireAuth, requireRole('ADMIN'))

const SAFE_STAFF_SELECT = {
  id: true,
  name: true,
  email: true,
  role: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} as const

type SafeStaffRow = {
  id: string
  name: string
  email: string
  role: 'ADMIN' | 'OPERATIONS' | 'FINANCE'
  isActive: boolean
  createdAt: Date
  updatedAt: Date
}

const serializeStaff = ({ isActive, ...rest }: SafeStaffRow) => ({ ...rest, active: isActive })

const STAFF_AUDIT_ACTIONS = [
  'STAFF_CREATED',
  'STAFF_DISABLED',
  'STAFF_ENABLED',
  'STAFF_ROLE_CHANGED',
  'STAFF_UPDATED',
  'STAFF_PASSWORD_RESET',
]

/** GET /api/staff -> { items, summary, recentActivity } */
router.get('/', async (_req, res) => {
  const [rows, recentActivity] = await Promise.all([
    prisma.staffUser.findMany({
      select: SAFE_STAFF_SELECT,
      orderBy: [{ isActive: 'desc' }, { role: 'asc' }, { name: 'asc' }, { createdAt: 'asc' }],
    }),
    prisma.auditLog.findMany({
      where: { action: { in: STAFF_AUDIT_ACTIONS } },
      orderBy: { createdAt: 'desc' },
      take: 20,
      select: {
        id: true,
        action: true,
        metadata: true,
        createdAt: true,
        staffUser: { select: { id: true, name: true } },
      },
    }),
  ])

  const items = rows.map(serializeStaff)
  const summary = {
    total: items.length,
    activeCount: items.filter((u) => u.active).length,
    adminCount: items.filter((u) => u.active && u.role === 'ADMIN').length,
  }
  res.json({ items, summary, recentActivity })
})

/** POST /api/staff -> 201 safe staff user */
router.post('/', async (req, res) => {
  const data = createStaffSchema.parse(req.body ?? {})
  const passwordHash = await hashStaffPassword(data.password)

  const created = await prisma
    .$transaction(async (tx) => {
      const user = await tx.staffUser.create({
        data: {
          name: data.name,
          email: data.email,
          role: data.role,
          passwordHash,
          isActive: true,
        },
        select: SAFE_STAFF_SELECT,
      })
      await tx.auditLog.create({
        data: {
          staffUserId: staffOf(res).id,
          action: 'STAFF_CREATED',
          metadata: {
            targetStaffId: user.id,
            targetName: user.name,
            email: user.email,
            role: user.role,
          },
        },
      })
      return user
    })
    .catch((error: unknown) => {
      if ((error as { code?: string }).code === 'P2002') {
        throw conflict('An account with that email already exists.', 'EMAIL_TAKEN', {
          email: 'An account with that email already exists.',
        })
      }
      throw error
    })

  res.status(201).json(serializeStaff(created))
})

/** PATCH /api/staff/:id -> 200 updated safe staff user */
router.patch('/:id', async (req, res) => {
  const targetId = String(req.params.id)
  const actorId = staffOf(res).id
  const { name, role, active } = updateStaffSchema.parse(req.body ?? {})

  const updated = await prisma.$transaction(async (tx) => {
    // Lock target and active admins deterministically to prevent concurrent last-admin removal.
    await tx.$queryRaw`SELECT "id" FROM "StaffUser" WHERE "id" = ${targetId} OR ("role" = 'ADMIN' AND "isActive" = true) ORDER BY "id" FOR UPDATE`

    const target = await tx.staffUser.findUnique({ where: { id: targetId }, select: SAFE_STAFF_SELECT })
    if (!target) throw notFound('Staff member')

    // Check last-active-ADMIN before self-lockout so a sole admin receives 409 LAST_ADMIN_REQUIRED.
    const wasActiveAdmin = target.isActive && target.role === 'ADMIN'
    const willBeActiveAdmin = (active ?? target.isActive) && (role ?? target.role) === 'ADMIN'
    if (wasActiveAdmin && !willBeActiveAdmin) {
      const activeAdmins = await tx.staffUser.count({ where: { role: 'ADMIN', isActive: true } })
      if (activeAdmins <= 1) {
        throw conflict('At least one active Admin account is required.', 'LAST_ADMIN_REQUIRED')
      }
    }

    if (target.id === actorId && active === false) {
      throw badRequest('You cannot deactivate your own account.', 'CANNOT_DEACTIVATE_SELF')
    }
    if (target.id === actorId && role !== undefined && role !== 'ADMIN') {
      throw badRequest('You cannot change your own role away from Admin.', 'CANNOT_DEMOTE_SELF')
    }

    const next = await tx.staffUser.update({
      where: { id: targetId },
      data: {
        ...(name !== undefined ? { name } : {}),
        ...(role !== undefined ? { role } : {}),
        ...(active !== undefined ? { isActive: active } : {}),
      },
      select: SAFE_STAFF_SELECT,
    })

    if (active !== undefined && active !== target.isActive) {
      await tx.auditLog.create({
        data: {
          staffUserId: actorId,
          action: active ? 'STAFF_ENABLED' : 'STAFF_DISABLED',
          metadata: {
            targetStaffId: target.id,
            targetName: next.name,
            email: target.email,
          },
        },
      })
    }
    if (role !== undefined && role !== target.role) {
      await tx.auditLog.create({
        data: {
          staffUserId: actorId,
          action: 'STAFF_ROLE_CHANGED',
          metadata: {
            targetStaffId: target.id,
            targetName: next.name,
            email: target.email,
            fromRole: target.role,
            toRole: role,
          },
        },
      })
    }
    if (name !== undefined && name !== target.name) {
      await tx.auditLog.create({
        data: {
          staffUserId: actorId,
          action: 'STAFF_UPDATED',
          metadata: {
            targetStaffId: target.id,
            email: target.email,
            fromName: target.name,
            toName: name,
          },
        },
      })
    }

    return next
  })

  res.json(serializeStaff(updated))
})

/** POST /api/staff/:id/reset-password -> { ok: true } */
router.post('/:id/reset-password', async (req, res) => {
  const targetId = String(req.params.id)
  const { password } = resetStaffPasswordSchema.parse(req.body ?? {})
  const passwordHash = await hashStaffPassword(password)

  await prisma.$transaction(async (tx) => {
    const target = await tx.staffUser.findUnique({
      where: { id: targetId },
      select: { id: true, name: true, email: true },
    })
    if (!target) throw notFound('Staff member')

    await tx.staffUser.update({ where: { id: targetId }, data: { passwordHash } })
    await tx.auditLog.create({
      data: {
        staffUserId: staffOf(res).id,
        action: 'STAFF_PASSWORD_RESET',
        metadata: {
          targetStaffId: target.id,
          targetName: target.name,
          email: target.email,
        },
      },
    })
  })

  res.json({ ok: true })
})

export default router
