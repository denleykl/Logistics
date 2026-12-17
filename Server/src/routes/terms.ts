import { Router } from 'express'
import { CURRENT_TERMS_VERSION, DRAFT_QUESTIONS, DRAFT_TERMS_VERSION, termsByVersion } from '../lib/terms'
import { requireAuth } from '../middleware/requireAuth'

const router = Router()

/** Staff only: the newest agreement, and whether it is live or still a draft. */
router.get('/', requireAuth, (_req, res) => {
  res.json({ live: CURRENT_TERMS_VERSION, newest: termsByVersion(DRAFT_TERMS_VERSION), isDraft: CURRENT_TERMS_VERSION !== DRAFT_TERMS_VERSION, questions: DRAFT_QUESTIONS })
})

export default router
