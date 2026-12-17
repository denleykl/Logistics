import { Router } from 'express'
import { newestAgreement } from '../lib/agreements'
import { HttpError } from '../lib/errors'
import { requireAuth } from '../middleware/requireAuth'
import { rules } from '../settings'

const router = Router()

/** Staff only: the newest agreement, and whether it is live or still a draft. Read from its file each time, so edits to a draft show on refresh. */
router.get('/', requireAuth, (_req, res) => {
  const newest = newestAgreement()
  if (!newest?.file) throw new HttpError(422, newest ? `The draft cannot be read. ${newest.problem}` : 'There are no agreements in Server/content/agreements.', 'AGREEMENT_UNREADABLE')
  const live = rules.liveAgreement
  res.json({ live, newest: newest.file.terms, isDraft: newest.version !== live, questions: newest.file.questions })
})

export default router
