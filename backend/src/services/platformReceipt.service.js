const PDFDocument = require('pdfkit')

function money(value) {
  return `Rs. ${Number(value || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function latin(value) {
  return String(value || '').replace(/[^\x20-\x7E]/g, ' ').replace(/\s+/g, ' ').trim()
}

function dateLabel(value) {
  if (!value) return ''
  if (value instanceof Date) return value.toISOString().slice(0, 10)
  return String(value).slice(0, 10)
}

function generatePlatformReceiptBuffer({ payment, trust, billing }) {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({ size: 'A4', margins: { top: 48, bottom: 48, left: 48, right: 48 } })
      const chunks = []
      doc.on('data', (chunk) => chunks.push(chunk))
      doc.on('end', () => resolve(Buffer.concat(chunks)))
      doc.on('error', reject)

      doc.font('Helvetica-Bold').fontSize(16).fillColor('#7B1C1C').text('Fastlegal Technologies Pvt Ltd', { align: 'center' })
      doc.moveDown(0.2)
      doc.font('Helvetica').fontSize(10).fillColor('#333333').text('SANSTHAERP platform payment receipt', { align: 'center' })
      doc.moveDown(0.4)
      doc.font('Helvetica-Bold').fontSize(13).fillColor('#111111').text('PAYMENT RECEIPT', { align: 'center' })
      doc.moveDown(0.8)

      const left = doc.x
      doc.font('Helvetica').fontSize(10)
      doc.text(`Receipt No.: ${payment.receipt_number}`)
      doc.text(`Date: ${dateLabel(payment.payment_date)}`)
      doc.text(`Mode: ${latin(payment.payment_mode)}${payment.reference_no ? `  |  Ref: ${latin(payment.reference_no)}` : ''}`)
      doc.moveDown(0.6)
      doc.font('Helvetica-Bold').text('Received from')
      doc.font('Helvetica').text(latin(trust.name) || 'Trust')
      if (latin(trust.address)) doc.text(latin(trust.address))
      if (trust.phone) doc.text(`Phone: ${latin(trust.phone)}`)
      doc.moveDown(0.6)

      doc.font('Helvetica-Bold').fontSize(14).fillColor('#FF6B00').text(money(payment.amount), left)
      doc.font('Helvetica').fontSize(10).fillColor('#111111')
      doc.moveDown(0.4)
      doc.text(`Invoice amount: ${money(billing.invoice_amount)}`)
      doc.text(`Total received: ${money(billing.received)}`)
      doc.text(`Balance due: ${money(billing.remaining)}`)
      if (billing.due_date && billing.remaining > 0) doc.text(`Balance due date: ${billing.due_date}`)
      if (billing.amc_amount > 0) doc.text(`AMC amount: ${money(billing.amc_amount)}`)
      if (billing.amc_start && billing.amc_end) doc.text(`AMC period: ${billing.amc_start} to ${billing.amc_end}`)
      if (payment.notes) {
        doc.moveDown(0.4)
        doc.text(`Notes: ${latin(payment.notes)}`)
      }
      doc.moveDown(1.2)
      doc.fontSize(8).fillColor('#555555').text('This receipt is for SANSTHAERP software charges. It is not a temple donation receipt.')
      doc.text('Fastlegal Technologies Pvt Ltd')
      doc.end()
    } catch (err) {
      reject(err)
    }
  })
}

module.exports = { generatePlatformReceiptBuffer }
