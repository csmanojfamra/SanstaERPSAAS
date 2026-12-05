const prisma = require('../lib/prisma')
const { applyBillingStatus, SUSPENDED_MESSAGE } = require('../services/billing.service')

module.exports = async (req, res, next) => {
  try {
    await applyBillingStatus(req.jwtUser.trust_id)
    const user = await prisma.user.findFirst({
      where: { id: req.jwtUser.id, trust_id: req.jwtUser.trust_id },
      include: { trust: { include: { billing: true } } },
    })

    if (!user) {
      return res.status(403).json({
        success: false,
        message: 'User not found',
        code: 'USER_NOT_FOUND',
      })
    }

    if (!user.is_active) {
      return res.status(403).json({
        success: false,
        message: 'User account is inactive',
        code: 'USER_INACTIVE',
      })
    }

    if (!user.trust.is_active && !user.is_platform_admin) {
      const suspended = Boolean(user.trust.billing?.suspended_for_dues)
      return res.status(403).json({
        success: false,
        message: suspended ? SUSPENDED_MESSAGE : 'Trust account is inactive',
        code: suspended ? 'BILLING_SUSPENDED' : 'TRUST_INACTIVE',
      })
    }

    const { password_hash, ...safeUser } = user
    req.user = safeUser
    req.trustId = user.trust_id
    req.trust = user.trust

    // Update last login timestamp — fire and forget
    prisma.user
      .updateMany({
        where: { id: user.id, trust_id: user.trust_id },
        data: { last_login: new Date() },
      })
      .catch(() => {})

    next()
  } catch (err) {
    next(err)
  }
}

