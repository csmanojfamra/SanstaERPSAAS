const router = require('express').Router()
const bcrypt = require('bcryptjs')
const prisma = require('../../lib/prisma')
const {
  platformTrustSchema,
  platformBillingSchema,
  platformPaymentSchema,
  platformUserSchema,
  platformUserPatchSchema,
  validate,
} = require('../../utils/validators')
const {
  asDate,
  roundMoney,
  publicBilling,
  assertBillingDates,
  ensureBilling,
  nextReceiptNumber,
  applyBillingStatus,
  getTrustBilling,
} = require('../../services/billing.service')
const { generatePlatformReceiptBuffer } = require('../../services/platformReceipt.service')
const { createAuditLog } = require('../../services/audit.service')
const { z } = require('zod')
const {
  getPlatformWhatsAppRow,
  publicWhatsAppSettings,
} = require('../../services/whatsappConfig.service')

function trustSummary(trust) {
  return {
    id: trust.id,
    slug: trust.slug,
    custom_domain: trust.custom_domain,
    name: trust.name,
    name_hindi: trust.name_hindi,
    address: trust.address,
    phone: trust.phone,
    email: trust.email,
    receipt_prefix: trust.receipt_prefix,
    current_fy: trust.current_fy,
    is_active: trust.is_active,
    whatsapp_enabled: trust.whatsapp_enabled !== false,
    whatsapp_account: trust.whatsapp_account || '',
    whatsapp_template: trust.whatsapp_template || '',
    primary_color: trust.primary_color,
    secondary_color: trust.secondary_color,
    created_at: trust.created_at,
    user_count: trust._count?.users ?? undefined,
  }
}

function userSummary(user) {
  return {
    id: user.id,
    trust_id: user.trust_id,
    name: user.name,
    username: user.username,
    role: user.role,
    is_active: user.is_active,
    is_platform_admin: user.is_platform_admin,
    last_login: user.last_login,
    created_at: user.created_at,
  }
}

// GET /api/v1/platform/trusts
router.get('/trusts', async (req, res, next) => {
  try {
    const trusts = await prisma.trust.findMany({
      orderBy: { created_at: 'desc' },
      include: { _count: { select: { users: true } } },
    })
    const rows = []
    for (const trust of trusts) {
      const evaluated = await applyBillingStatus(trust.id)
      rows.push({
        ...trustSummary(trust),
        is_active: evaluated.is_active == null ? trust.is_active : evaluated.is_active,
        billing: publicBilling(evaluated.billing),
      })
    }
    res.json({
      success: true,
      trusts: rows,
    })
  } catch (err) {
    next(err)
  }
})

// POST /api/v1/platform/trusts — onboard new trust + first admin
router.post('/trusts', async (req, res, next) => {
  try {
    const data = validate(platformTrustSchema, req.body)

    const existingPrefix = await prisma.trust.findFirst({
      where: { receipt_prefix: data.receipt_prefix },
    })
    if (existingPrefix) {
      return res.status(409).json({
        success: false,
        message: 'Receipt prefix is already used by another trust',
        code: 'RECEIPT_PREFIX_TAKEN',
      })
    }

    const existingSlug = await prisma.trust.findFirst({
      where: { slug: data.slug },
    })
    if (existingSlug) {
      return res.status(409).json({
        success: false,
        message: 'Subdomain slug is already taken',
        code: 'SLUG_TAKEN',
      })
    }

    const passwordHash = await bcrypt.hash(data.admin_password, 12)

    const result = await prisma.$transaction(async (tx) => {
      const trust = await tx.trust.create({
        data: {
          slug: data.slug,
          name: data.name,
          name_hindi: data.name_hindi,
          address: data.address,
          phone: data.phone,
          email: data.email || null,
          receipt_prefix: data.receipt_prefix,
          current_fy: data.current_fy || '2025-26',
          primary_color: data.primary_color || '#FF6B00',
          secondary_color: data.secondary_color || '#7B1C1C',
        },
      })

      const adminUser = await tx.user.create({
        data: {
          trust_id: trust.id,
          name: data.admin_name,
          username: data.admin_username,
          password_hash: passwordHash,
          role: 'ADMIN',
        },
      })

      const invoiceAmount = roundMoney(data.invoice_amount || 0)
      const paymentReceived = roundMoney(data.payment_received || 0)
      const amcStart = data.amc_start || null
      const amcEnd = data.amc_end || null
      const dueDate = data.due_date || null
      assertBillingDates({
        invoiceAmount,
        received: paymentReceived,
        amcStart,
        amcEnd,
        dueDate,
      })

      const billing = await tx.trustBilling.create({
        data: {
          trust_id: trust.id,
          invoice_amount: invoiceAmount,
          amc_amount: roundMoney(data.amc_amount || 0),
          amc_start: amcStart ? asDate(amcStart) : null,
          amc_end: amcEnd ? asDate(amcEnd) : null,
          due_date: dueDate ? asDate(dueDate) : null,
          notes: data.billing_notes || null,
        },
      })

      if (paymentReceived > 0) {
        await tx.trustPayment.create({
          data: {
            trust_id: trust.id,
            billing_id: billing.id,
            receipt_number: await nextReceiptNumber(tx),
            amount: paymentReceived,
            payment_date: asDate(new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })),
            payment_mode: data.payment_mode || 'NEFT',
            reference_no: data.payment_reference || null,
            notes: 'Received at activation',
            created_by: req.platformAdmin?.id || null,
          },
        })
      }

      return { trust, adminUser }
    })

    await createAuditLog({
      trust_id: result.trust.id,
      user_id: req.platformAdmin.id,
      module: 'PLATFORM',
      action: 'CREATE',
      entity_type: 'Trust',
      entity_id: result.trust.id,
      description: `Platform onboarded trust: ${result.trust.name}`,
      ip_address: req.ip || null,
      user_agent: req.headers['user-agent'] || null,
    })

    res.status(201).json({
      success: true,
      message: 'Trust onboarded successfully',
      trust: trustSummary({ ...result.trust, _count: { users: 1 } }),
      admin_user: userSummary(result.adminUser),
    })
  } catch (err) {
    if (err.status === 400) {
      return res.status(400).json({ success: false, message: err.message, code: 'BILLING_INVALID' })
    }
    if (err.code === 'P2002') {
      return res.status(409).json({
        success: false,
        message: 'Username already exists for this trust',
        code: 'USERNAME_TAKEN',
      })
    }
    next(err)
  }
})

// GET /api/v1/platform/trusts/:trustId/users
router.get('/trusts/:trustId/users', async (req, res, next) => {
  try {
    const { trustId } = req.params
    const trust = await prisma.trust.findUnique({
      where: { id: trustId },
      include: {
        users: { orderBy: { created_at: 'asc' } },
      },
    })

    if (!trust) {
      return res.status(404).json({ success: false, message: 'Trust not found', code: 'NOT_FOUND' })
    }

    res.json({
      success: true,
      trust: trustSummary({ ...trust, _count: { users: trust.users.length } }),
      users: trust.users.map(userSummary),
    })
  } catch (err) {
    next(err)
  }
})

// POST /api/v1/platform/trusts/:trustId/users
router.post('/trusts/:trustId/users', async (req, res, next) => {
  try {
    const { trustId } = req.params
    const data = validate(platformUserSchema, req.body)

    const trust = await prisma.trust.findUnique({ where: { id: trustId } })
    if (!trust) {
      return res.status(404).json({ success: false, message: 'Trust not found', code: 'NOT_FOUND' })
    }

    const passwordHash = await bcrypt.hash(data.password, 12)

    const user = await prisma.user.create({
      data: {
        trust_id: trustId,
        name: data.name,
        username: data.username,
        password_hash: passwordHash,
        role: data.role,
      },
    })

    await createAuditLog({
      trust_id: trustId,
      user_id: req.platformAdmin.id,
      module: 'PLATFORM',
      action: 'CREATE',
      entity_type: 'User',
      entity_id: user.id,
      description: `Platform created user ${user.username} (${user.role})`,
      ip_address: req.ip || null,
      user_agent: req.headers['user-agent'] || null,
    })

    res.status(201).json({
      success: true,
      message: 'User created successfully',
      user: userSummary(user),
    })
  } catch (err) {
    if (err.code === 'P2002') {
      return res.status(409).json({
        success: false,
        message: 'Username already exists for this trust',
        code: 'USERNAME_TAKEN',
      })
    }
    next(err)
  }
})

// PATCH /api/v1/platform/users/:userId
router.patch('/users/:userId', async (req, res, next) => {
  try {
    const { userId } = req.params
    const data = validate(platformUserPatchSchema, req.body)

    const existing = await prisma.user.findUnique({ where: { id: userId } })
    if (!existing) {
      return res.status(404).json({ success: false, message: 'User not found', code: 'NOT_FOUND' })
    }

    if (existing.is_platform_admin && data.is_active === false) {
      return res.status(400).json({
        success: false,
        message: 'Cannot deactivate a platform administrator from this screen',
        code: 'CANNOT_DEACTIVATE_PLATFORM_ADMIN',
      })
    }

    const user = await prisma.user.update({
      where: { id: userId },
      data: {
        ...(data.is_active !== undefined ? { is_active: data.is_active } : {}),
        ...(data.role !== undefined ? { role: data.role } : {}),
      },
    })

    await createAuditLog({
      trust_id: user.trust_id,
      user_id: req.platformAdmin.id,
      module: 'PLATFORM',
      action: 'UPDATE',
      entity_type: 'User',
      entity_id: user.id,
      description: `Platform updated user ${user.username}`,
      ip_address: req.ip || null,
      user_agent: req.headers['user-agent'] || null,
    })

    res.json({ success: true, user: userSummary(user) })
  } catch (err) {
    next(err)
  }
})

const whatsappSettingsSchema = z.object({
  base_url: z.string().url().max(200),
  account_name: z.string().min(1).max(80),
  template_name: z.string().min(1).max(80).regex(/^[a-z0-9_]+$/, 'Template name uses lowercase letters, numbers, and underscores'),
  api_key: z.string().max(200).optional().or(z.literal('')),
})

const trustWhatsAppSchema = z.object({
  whatsapp_enabled: z.boolean(),
  whatsapp_account: z.string().max(80).optional().or(z.literal('')),
  whatsapp_template: z
    .string()
    .max(80)
    .regex(/^[a-z0-9_]*$/, 'Template name uses lowercase letters, numbers, and underscores')
    .optional()
    .or(z.literal('')),
})

// GET /api/v1/platform/whatsapp
router.get('/whatsapp', async (req, res, next) => {
  try {
    const row = await getPlatformWhatsAppRow()
    res.json({ success: true, whatsapp: publicWhatsAppSettings(row) })
  } catch (err) {
    next(err)
  }
})

// PUT /api/v1/platform/whatsapp
router.put('/whatsapp', async (req, res, next) => {
  try {
    const data = validate(whatsappSettingsSchema, req.body)
    const current = await getPlatformWhatsAppRow()
    const incomingKey = (data.api_key || '').trim()
    const api_key = incomingKey || current?.api_key || ''

    const saved = await prisma.platformWhatsApp.upsert({
      where: { id: 'default' },
      create: {
        id: 'default',
        base_url: data.base_url.replace(/\/$/, ''),
        api_key,
        account_name: data.account_name.trim(),
        template_name: data.template_name.trim(),
      },
      update: {
        base_url: data.base_url.replace(/\/$/, ''),
        api_key,
        account_name: data.account_name.trim(),
        template_name: data.template_name.trim(),
      },
    })

    await createAuditLog({
      trust_id: req.platformAdmin.trust_id,
      user_id: req.platformAdmin.id,
      module: 'PLATFORM',
      action: 'UPDATE',
      entity_type: 'PlatformWhatsApp',
      entity_id: saved.id,
      description: 'Platform updated WhatsApp connection',
      ip_address: req.ip || null,
      user_agent: req.headers['user-agent'] || null,
      metadata: { account_name: saved.account_name, key_updated: Boolean(incomingKey) },
    })

    res.json({ success: true, whatsapp: publicWhatsAppSettings(saved) })
  } catch (err) {
    next(err)
  }
})

// PUT /api/v1/platform/trusts/:trustId/whatsapp
router.put('/trusts/:trustId/whatsapp', async (req, res, next) => {
  try {
    const data = validate(trustWhatsAppSchema, req.body)
    const existing = await prisma.trust.findUnique({ where: { id: req.params.trustId } })
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Trust not found', code: 'NOT_FOUND' })
    }

    const trust = await prisma.trust.update({
      where: { id: existing.id },
      data: {
        whatsapp_enabled: data.whatsapp_enabled,
        whatsapp_account: (data.whatsapp_account || '').trim() || null,
        whatsapp_template: (data.whatsapp_template || '').trim() || null,
      },
    })

    await createAuditLog({
      trust_id: trust.id,
      user_id: req.platformAdmin.id,
      module: 'PLATFORM',
      action: 'UPDATE',
      entity_type: 'Trust',
      entity_id: trust.id,
      description: `Platform updated WhatsApp number for ${trust.name}`,
      ip_address: req.ip || null,
      user_agent: req.headers['user-agent'] || null,
      metadata: {
        whatsapp_enabled: trust.whatsapp_enabled,
        whatsapp_account: trust.whatsapp_account,
      },
    })

    res.json({
      success: true,
      trust: trustSummary(trust),
    })
  } catch (err) {
    next(err)
  }
})

function billingError(res, err, next) {
  if (err.status === 400) {
    return res.status(400).json({ success: false, message: err.message, code: 'BILLING_INVALID' })
  }
  return next(err)
}

// GET /api/v1/platform/trusts/:trustId/billing
router.get('/trusts/:trustId/billing', async (req, res, next) => {
  try {
    const trust = await prisma.trust.findUnique({ where: { id: req.params.trustId } })
    if (!trust) return res.status(404).json({ success: false, message: 'Trust not found' })
    const detail = await getTrustBilling(trust.id)
    res.json({
      success: true,
      trust: trustSummary(trust),
      billing: detail.billing,
    })
  } catch (err) {
    next(err)
  }
})

// PUT /api/v1/platform/trusts/:trustId/billing
router.put('/trusts/:trustId/billing', async (req, res, next) => {
  try {
    const trust = await prisma.trust.findUnique({ where: { id: req.params.trustId } })
    if (!trust) return res.status(404).json({ success: false, message: 'Trust not found' })
    const data = validate(platformBillingSchema, req.body)
    const existing = await ensureBilling(trust.id)
    const payments = await prisma.trustPayment.findMany({ where: { billing_id: existing.id } })
    const received = roundMoney(payments.reduce((sum, row) => sum + Number(row.amount), 0))
    assertBillingDates({
      invoiceAmount: roundMoney(data.invoice_amount),
      received,
      amcStart: data.amc_start || null,
      amcEnd: data.amc_end || null,
      dueDate: data.due_date || null,
    })
    await prisma.trustBilling.update({
      where: { id: existing.id },
      data: {
        invoice_amount: roundMoney(data.invoice_amount),
        amc_amount: roundMoney(data.amc_amount),
        amc_start: data.amc_start ? asDate(data.amc_start) : null,
        amc_end: data.amc_end ? asDate(data.amc_end) : null,
        due_date: data.due_date ? asDate(data.due_date) : null,
        notes: data.notes || null,
      },
    })
    await applyBillingStatus(trust.id)
    const detail = await getTrustBilling(trust.id)
    res.json({ success: true, billing: detail.billing })
  } catch (err) {
    billingError(res, err, next)
  }
})

// POST /api/v1/platform/trusts/:trustId/payments
router.post('/trusts/:trustId/payments', async (req, res, next) => {
  try {
    const trust = await prisma.trust.findUnique({ where: { id: req.params.trustId } })
    if (!trust) return res.status(404).json({ success: false, message: 'Trust not found' })
    const data = validate(platformPaymentSchema, req.body)
    const billing = await ensureBilling(trust.id)
    const payments = await prisma.trustPayment.findMany({ where: { billing_id: billing.id } })
    const received = roundMoney(payments.reduce((sum, row) => sum + Number(row.amount), 0))
    const invoice = roundMoney(billing.invoice_amount)
    const amount = roundMoney(data.amount)
    if (invoice + 0.001 < received + amount) {
      return res.status(400).json({
        success: false,
        message: 'Payment is more than the invoice balance. Increase the invoice amount first.',
        code: 'BILLING_INVALID',
      })
    }
    const payment = await prisma.$transaction(async (tx) => {
      return tx.trustPayment.create({
        data: {
          trust_id: trust.id,
          billing_id: billing.id,
          receipt_number: await nextReceiptNumber(tx),
          amount,
          payment_date: asDate(data.payment_date),
          payment_mode: data.payment_mode,
          reference_no: data.reference_no || null,
          notes: data.notes || null,
          created_by: req.platformAdmin?.id || null,
        },
      })
    })
    await applyBillingStatus(trust.id)
    const detail = await getTrustBilling(trust.id)
    res.status(201).json({
      success: true,
      payment: detail.billing.payments.find((row) => row.id === payment.id) || payment,
      billing: detail.billing,
    })
  } catch (err) {
    billingError(res, err, next)
  }
})

// GET /api/v1/platform/trusts/:trustId/payments/:paymentId/pdf
router.get('/trusts/:trustId/payments/:paymentId/pdf', async (req, res, next) => {
  try {
    const payment = await prisma.trustPayment.findFirst({
      where: { id: req.params.paymentId, trust_id: req.params.trustId },
    })
    if (!payment) return res.status(404).json({ success: false, message: 'Receipt not found' })
    const trust = await prisma.trust.findUnique({ where: { id: payment.trust_id } })
    const detail = await getTrustBilling(trust.id)
    const buffer = await generatePlatformReceiptBuffer({
      payment: {
        ...payment,
        payment_date: payment.payment_date,
        amount: Number(payment.amount),
      },
      trust,
      billing: detail.billing,
    })
    const filename = `${payment.receipt_number.replace(/\//g, '-')}.pdf`
    res.setHeader('Content-Type', 'application/pdf')
    res.setHeader('Content-Disposition', `inline; filename="${filename}"`)
    res.send(buffer)
  } catch (err) {
    next(err)
  }
})

module.exports = router
