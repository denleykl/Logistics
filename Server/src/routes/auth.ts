import bcrypt from 'bcryptjs'
import { Router } from 'express'
import { BCRYPT_COST, passwordFingerprint, signStaffToken, verifyStaffPassword } from '../lib/auth'
import { HttpError } from '../lib/errors'
import { prisma } from '../lib/prisma'
import { loginSchema } from '../lib/validation'

const router = Router()

// Compared against when the email is unknown, so response time does not reveal which emails exist.
const DUMMY_HASH = bcrypt.hashSync('no-such-account', BCRYPT_COST)

/** POST /api/auth/login -> { token, staff } */
router.post('/login', async (req, res) => {
  const { email, password } = loginSchema.parse(req.body ?? {})
  const staff = await prisma.staffUser.findUnique({ where: { email } })
  const matches = await verifyStaffPassword(password, staff?.passwordHash ?? DUMMY_HASH)
  if (!staff || !matches) throw new HttpError(401, 'Wrong email or password.', 'INVALID_CREDENTIALS')
  if (!staff.isActive) throw new HttpError(403, 'This account has been deactivated. Ask an administrator.', 'ACCOUNT_DISABLED')

  const token = signStaffToken({
    staffId: staff.id,
    email: staff.email,
    name: staff.name,
    role: staff.role,
    pwdFp: passwordFingerprint(staff.passwordHash),
  })
  res.json({ token, staff: { id: staff.id, name: staff.name, email: staff.email, role: staff.role } })
})

export default router
