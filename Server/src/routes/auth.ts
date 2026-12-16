import { Router } from 'express'
import bcrypt from 'bcryptjs'
import { prisma } from '../lib/prisma'
import { signStaffToken } from '../lib/auth'

const router = Router()

/**
 * POST /api/auth/login
 * Staff-only login. Returns a JWT the dashboard stores and sends
 * as "Authorization: Bearer <token>" on every subsequent request.
 */
router.post('/login', async (req, res) => {
  const { email, password } = req.body ?? {}
  if (!email || !password) {
    return res.status(400).json({ error: 'Email and password are required.' })
  }

  const staff = await prisma.staffUser.findUnique({ where: { email } })
  if (!staff) {
    return res.status(401).json({ error: 'Invalid email or password.' })
  }

  const valid = await bcrypt.compare(password, staff.passwordHash)
  if (!valid) {
    return res.status(401).json({ error: 'Invalid email or password.' })
  }

  const token = signStaffToken({ staffId: staff.id, email: staff.email, role: staff.role })
  res.json({ token, staff: { id: staff.id, name: staff.name, email: staff.email, role: staff.role } })
})

export default router
