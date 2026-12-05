const router = require('express').Router()
const { applyBillingStatus, noticeFromSummary, SUSPENDED_MESSAGE } = require('../../services/billing.service')

// GET /api/v1/billing/notice — reminder for the logged-in tenant
router.get('/notice', async (req, res, next) => {
  try {
    if (req.user?.is_platform_admin) {
      return res.json({ success: true, notice: null })
    }
    const { summary, billing } = await applyBillingStatus(req.trustId)
    if (billing?.suspended_for_dues || summary.past_grace) {
      return res.status(403).json({
        success: false,
        message: SUSPENDED_MESSAGE,
        code: 'BILLING_SUSPENDED',
      })
    }
    res.json({ success: true, notice: noticeFromSummary(summary) })
  } catch (err) {
    next(err)
  }
})

module.exports = router
