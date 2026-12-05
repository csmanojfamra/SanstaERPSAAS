const prisma = require('../lib/prisma')

const GRACE_DAYS = 5
const REMINDER_DAYS = 5
const PAYMENT_MODES = ['CASH', 'UPI', 'NEFT', 'RTGS', 'CHEQUE', 'ONLINE']

function roundMoney(value) {
  return Math.round((Number(value) || 0) * 100) / 100
}

function todayIst() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
}

function asDate(iso) {
  if (!iso) return null
  return new Date(`${String(iso).slice(0, 10)}T00:00:00.000Z`)
}

function isoDate(value) {
  if (!value) return null
  if (typeof value === 'string') return value.slice(0, 10)
  return new Date(value).toISOString().slice(0, 10)
}

function addDays(iso, days) {
  const date = asDate(iso)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

function dayDiff(fromIso, toIso) {
  return Math.round((asDate(toIso).getTime() - asDate(fromIso).getTime()) / 86400000)
}

function currentFinancialYear(iso = todayIst()) {
  const [year, month] = iso.split('-').map(Number)
  const start = month >= 4 ? year : year - 1
  return `${start}-${String(start + 1).slice(-2)}`
}

function emptySummary() {
  return {
    invoice_amount: 0,
    amc_amount: 0,
    amc_start: null,
    amc_end: null,
    due_date: null,
    received: 0,
    remaining: 0,
    suspended_for_dues: false,
    reminder: false,
    overdue: false,
    past_grace: false,
    deactivate_on: null,
    days_until_due: null,
    status: 'not_set',
    notes: '',
  }
}

function summarize(billing) {
  if (!billing) return emptySummary()
  const invoice = roundMoney(billing.invoice_amount)
  const received = roundMoney((billing.payments || []).reduce((sum, row) => sum + Number(row.amount), 0))
  const remaining = roundMoney(Math.max(0, invoice - received))
  const today = todayIst()
  const due = isoDate(billing.due_date)
  const daysUntilDue = due ? dayDiff(today, due) : null
  const overdue = remaining > 0 && daysUntilDue != null && daysUntilDue < 0
  const pastGrace = remaining > 0 && due != null && dayDiff(due, today) > GRACE_DAYS
  const reminder = remaining > 0 && due != null && daysUntilDue <= REMINDER_DAYS && !pastGrace
  let status = 'clear'
  if (!billing.id) status = 'not_set'
  else if (pastGrace) status = 'suspended'
  else if (remaining <= 0) status = 'clear'
  else if (overdue) status = 'overdue'
  else if (reminder) status = 'due_soon'
  else if (remaining > 0) status = 'open'
  return {
    invoice_amount: invoice,
    amc_amount: roundMoney(billing.amc_amount),
    amc_start: isoDate(billing.amc_start),
    amc_end: isoDate(billing.amc_end),
    due_date: due,
    received,
    remaining,
    suspended_for_dues: Boolean(billing.suspended_for_dues),
    reminder,
    overdue,
    past_grace: pastGrace,
    deactivate_on: due ? addDays(due, GRACE_DAYS + 1) : null,
    days_until_due: daysUntilDue,
    status,
    notes: billing.notes || '',
  }
}

function publicBilling(billing) {
  const summary = summarize(billing)
  return {
    ...summary,
    payments: (billing?.payments || []).map((row) => ({
      id: row.id,
      receipt_number: row.receipt_number,
      amount: roundMoney(row.amount),
      payment_date: isoDate(row.payment_date),
      payment_mode: row.payment_mode,
      reference_no: row.reference_no || '',
      notes: row.notes || '',
      created_at: row.created_at,
    })),
  }
}

function noticeFromSummary(summary) {
  if (!summary.reminder) return null
  const when = summary.overdue
    ? `Payment of Rs. ${summary.remaining.toLocaleString('en-IN')} was due on ${summary.due_date}.`
    : `Payment of Rs. ${summary.remaining.toLocaleString('en-IN')} is due on ${summary.due_date}.`
  return {
    ...summary,
    message: `${when} You can continue to log in until ${summary.deactivate_on}. After that the account deactivates if the balance is still unpaid.`,
  }
}

function assertBillingDates({ invoiceAmount, received, amcStart, amcEnd, dueDate }) {
  if (amcStart && amcEnd && amcEnd < amcStart) {
    const error = new Error('AMC end date cannot be before the start date')
    error.status = 400
    throw error
  }
  if ((amcStart && !amcEnd) || (!amcStart && amcEnd)) {
    const error = new Error('Enter both AMC start and end dates')
    error.status = 400
    throw error
  }
  const remaining = roundMoney(Math.max(0, invoiceAmount - received))
  if (remaining > 0 && !dueDate) {
    const error = new Error('Due date is required when a balance remains')
    error.status = 400
    throw error
  }
  if (invoiceAmount + 0.001 < received) {
    const error = new Error('Invoice amount cannot be less than payments already received')
    error.status = 400
    throw error
  }
}

async function ensureBilling(trustId, tx = prisma) {
  const existing = await tx.trustBilling.findUnique({ where: { trust_id: trustId } })
  if (existing) return existing
  return tx.trustBilling.create({
    data: { trust_id: trustId, invoice_amount: 0, amc_amount: 0 },
  })
}

async function nextReceiptNumber(tx) {
  const fy = currentFinancialYear()
  const prefix = `FL/${fy}/`
  const rows = await tx.trustPayment.findMany({
    where: { receipt_number: { startsWith: prefix } },
    select: { receipt_number: true },
  })
  const max = rows.reduce((highest, row) => {
    const n = parseInt(String(row.receipt_number).split('/').pop(), 10)
    return Number.isFinite(n) ? Math.max(highest, n) : highest
  }, 0)
  return `${prefix}${String(max + 1).padStart(4, '0')}`
}

async function applyBillingStatus(trustId, tx = prisma) {
  const billing = await tx.trustBilling.findUnique({
    where: { trust_id: trustId },
    include: { payments: { orderBy: [{ payment_date: 'desc' }, { created_at: 'desc' }] } },
  })
  if (!billing) return { billing: null, summary: emptySummary(), is_active: null }

  const summary = summarize(billing)
  const trust = await tx.trust.findUnique({
    where: { id: trustId },
    select: { is_active: true },
  })
  if (!trust) return { billing, summary }

  let isActive = trust.is_active
  if (summary.past_grace) {
    if (trust.is_active || !billing.suspended_for_dues) {
      await tx.trust.update({ where: { id: trustId }, data: { is_active: false } })
      await tx.trustBilling.update({
        where: { id: billing.id },
        data: { suspended_for_dues: true },
      })
      billing.suspended_for_dues = true
      summary.suspended_for_dues = true
      summary.status = 'suspended'
    }
    isActive = false
  } else if (billing.suspended_for_dues) {
    await tx.trust.update({ where: { id: trustId }, data: { is_active: true } })
    await tx.trustBilling.update({
      where: { id: billing.id },
      data: { suspended_for_dues: false },
    })
    billing.suspended_for_dues = false
    summary.suspended_for_dues = false
    isActive = true
  }

  return { billing, summary, is_active: isActive }
}

async function getTrustBilling(trustId) {
  const { billing, summary } = await applyBillingStatus(trustId)
  return { billing: publicBilling(billing), summary }
}

const SUSPENDED_MESSAGE =
  'This account is deactivated because payment was not received within 5 days of the due date. Contact Fastlegal to restore access.'

module.exports = {
  GRACE_DAYS,
  REMINDER_DAYS,
  PAYMENT_MODES,
  roundMoney,
  todayIst,
  asDate,
  isoDate,
  summarize,
  publicBilling,
  noticeFromSummary,
  assertBillingDates,
  ensureBilling,
  nextReceiptNumber,
  applyBillingStatus,
  getTrustBilling,
  SUSPENDED_MESSAGE,
}
