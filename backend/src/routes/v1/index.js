const router = require('express').Router()
const authMiddleware = require('../../../src/middleware/auth')
const tenantResolver = require('../../../src/middleware/tenantResolver')
const requireAdmin = require('../../../src/middleware/requireAdmin')

const requirePlatformAdmin = require('../../../src/middleware/requirePlatformAdmin')

const protect = [authMiddleware, tenantResolver]
const adminOnly = [authMiddleware, tenantResolver, requireAdmin]
const platformOnly = [authMiddleware, requirePlatformAdmin]

router.use('/auth', require('./auth'))
router.use('/platform', platformOnly, require('./platform'))
router.use('/billing', protect, require('./billing'))
router.use('/donations', protect, require('./donations'))
router.use('/donors', protect, require('./donors'))
router.use('/prasad-tokens', protect, require('./prasad'))
router.use('/trustees', protect, require('./trustees'))
router.use('/expenses', protect, require('./expenses'))
router.use('/inkind', protect, require('./inkind'))
router.use('/commitments', protect, require('./commitments'))
router.use('/vendors', protect, require('./vendors'))
router.use('/accounting', protect, require('./accounting'))
router.use('/reports', protect, require('./reports'))
router.use('/analytics', protect, require('./analytics'))
router.use('/cashbook', adminOnly, require('./cashbook'))
router.use('/settings', adminOnly, require('./settings'))
router.use('/users', adminOnly, require('./users'))
router.use('/public', require('./public'))

module.exports = router

