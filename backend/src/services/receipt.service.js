const PDFDocument = require('pdfkit')
const path = require('path')
const fs = require('fs')

const { amountToHindiWords, formatIndianNumber } = require('../utils/hindiNumbers')

const FONT_DIR = path.join(__dirname, '../../fonts')
const FONT_REGULAR = path.join(FONT_DIR, 'NotoSansDevanagari-Regular.ttf')
const FONT_BOLD = path.join(FONT_DIR, 'NotoSansDevanagari-Bold.ttf')

const FONTS_AVAILABLE = fs.existsSync(FONT_REGULAR) && fs.existsSync(FONT_BOLD)

if (!FONTS_AVAILABLE) {
  console.warn(
    '[receipt] Hindi fonts missing in backend/fonts — Devanagari will render incorrectly. Add NotoSansDevanagari Regular/Bold TTFs.',
  )
}

const COLORS = {
  saffron: '#FF6B00',
  maroon: '#7B1C1C',
  cream: '#FFF8F0',
  black: '#1A1A1A',
}

const DEVANAGARI_RE = /[\u0900-\u097F\uA8E0-\uA8FF]/

function hasDevanagari(text) {
  return DEVANAGARI_RE.test(String(text || ''))
}

function registerFonts(doc) {
  if (FONTS_AVAILABLE) {
    doc.registerFont('hindi', FONT_REGULAR)
    doc.registerFont('hindi-bold', FONT_BOLD)
  }
}

function useLatin(doc, bold = false) {
  doc.font(bold ? 'Helvetica-Bold' : 'Helvetica')
}

function useHindi(doc, bold = false) {
  if (FONTS_AVAILABLE) {
    doc.font(bold ? 'hindi-bold' : 'hindi')
  } else {
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica')
  }
}

function useFontForText(doc, text, bold = false) {
  if (hasDevanagari(text)) {
    useHindi(doc, bold)
  } else {
    useLatin(doc, bold)
  }
}

/** Never mix scripts in one text() call — PDFKit corrupts mixed Hindi/Latin. */
function textLatin(doc, text, x, y, opts = {}) {
  useLatin(doc, opts.bold)
  doc.fillColor(opts.color || COLORS.black).fontSize(opts.size || 8)
  doc.text(text, x, y, { width: opts.width, align: opts.align })
}

function textHindi(doc, text, x, y, opts = {}) {
  useHindi(doc, opts.bold)
  doc.fillColor(opts.color || COLORS.black).fontSize(opts.size || 8)
  doc.text(text, x, y, { width: opts.width, align: opts.align })
}

/** Devanagari font has no A–Z. One mixed text() call draws the whole line as boxes. */
function scriptRuns(text) {
  const runs = []
  let current = null
  for (const ch of String(text || '')) {
    const hindi = hasDevanagari(ch)
    if (!current || current.hindi !== hindi) {
      current = { hindi, text: ch }
      runs.push(current)
    } else {
      current.text += ch
    }
  }
  return runs
}

function drawCenteredRuns(doc, text, x, y, opts = {}) {
  const size = opts.size || 8
  const runs = scriptRuns(text).filter((run) => run.text.length)
  if (!runs.length) return false

  const measured = runs.map((run) => {
    if (run.hindi) useHindi(doc, false)
    else useLatin(doc, opts.bold)
    doc.fontSize(size)
    return { ...run, w: doc.widthOfString(run.text) }
  })
  const total = measured.reduce((sum, run) => sum + run.w, 0)
  let cursor = x + Math.max(0, ((opts.width || 0) - total) / 2)

  for (const run of measured) {
    if (run.hindi) useHindi(doc, false)
    else useLatin(doc, opts.bold)
    doc.fillColor(opts.color || COLORS.black).fontSize(size)
    doc.text(run.text, cursor, y, { lineBreak: false })
    cursor += run.w
  }
  return true
}

function formatDate(date) {
  return new Date(date).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  })
}

const paymentModeMap = {
  CASH: 'Cash',
  UPI: 'UPI',
  CHEQUE: 'Cheque',
  NEFT: 'NEFT',
  RTGS: 'RTGS',
  DD: 'Demand Draft',
  ONLINE: 'Online',
}

const paymentModeHindiMap = {
  CASH: 'नकद',
  UPI: 'यूपीआई',
  CHEQUE: 'चेक',
  NEFT: 'एनईएफटी',
  RTGS: 'आरटीजीएस',
  DD: 'डिमांड ड्राफ्ट',
  ONLINE: 'ऑनलाइन',
}

/** Draw Hindi label + Latin/Hindi value without mixing scripts in one PDFKit text(). */
function textHindiThenValue(doc, hindiLabel, value, x, y, opts = {}) {
  const size = opts.size || 8
  const gap = opts.gap ?? 4
  useHindi(doc, opts.bold)
  doc.fillColor(opts.color || COLORS.black).fontSize(size)
  const label = String(hindiLabel || '')
  const labelW = doc.widthOfString(label)
  doc.text(label, x, y, { lineBreak: false })
  const valueStr = String(value ?? '')
  if (!valueStr) return
  useFontForText(doc, valueStr, opts.bold)
  doc.fillColor(opts.color || COLORS.black).fontSize(size)
  doc.text(` ${valueStr}`, x + labelW + gap, y, {
    width: opts.width != null ? Math.max(20, opts.width - labelW - gap) : undefined,
    align: opts.align,
  })
}

function drawDoubleBorder(doc, x, y, w, h, primary, secondary) {
  doc.rect(x, y, w, h).lineWidth(2).strokeColor(primary).stroke()
  doc.rect(x + 4, y + 4, w - 8, h - 8).lineWidth(0.75).strokeColor(secondary).stroke()
}

function drawTableRow(doc, x, y, w, hindiLabel, value, labelW = 118) {
  const rowH = 20
  doc.rect(x, y, w, rowH).lineWidth(0.5).strokeColor(COLORS.maroon).stroke()
  doc.moveTo(x + labelW, y).lineTo(x + labelW, y + rowH).stroke()

  textHindi(doc, hindiLabel, x + 6, y + 6, {
    width: labelW - 10,
    bold: true,
    color: COLORS.maroon,
    size: 8,
  })

  useFontForText(doc, value)
  doc.fillColor(COLORS.black).fontSize(8).text(String(value || '-'), x + labelW + 6, y + 6, {
    width: w - labelW - 12,
  })

  return y + rowH
}

async function generateReceiptBuffer(donation, trust) {
  return new Promise((resolve, reject) => {
    try {
      const primary = trust.primary_color || COLORS.saffron
      const secondary = trust.secondary_color || COLORS.maroon

      const doc = new PDFDocument({
        size: [419.53, 595.28],
        margins: { top: 0, bottom: 0, left: 0, right: 0 },
      })

      const buffers = []
      doc.on('data', (b) => buffers.push(b))
      doc.on('end', () => resolve(Buffer.concat(buffers)))
      doc.on('error', reject)

      registerFonts(doc)

      const pageW = doc.page.width
      const pageH = doc.page.height
      const m = 14
      const innerX = m + 6
      const innerW = pageW - 2 * innerX

      doc.rect(0, 0, pageW, pageH).fill(COLORS.cream)
      drawDoubleBorder(doc, m, m, pageW - 2 * m, pageH - 2 * m, primary, secondary)

      let y = m + 12

      textHindi(doc, 'ॐ', innerX, y, { align: 'center', width: innerW, size: 22, color: primary, bold: true })
      y += 28

      // Hindi name may include an English word. Keep each script on its own font
      // or the Devanagari face prints the whole title as empty boxes.
      const nameHi = String(trust.name_hindi || '').trim()
      if (nameHi && hasDevanagari(nameHi)) {
        drawCenteredRuns(doc, nameHi, innerX, y, {
          width: innerW,
          size: 13,
          color: secondary,
        })
        y += 20
      }

      if (trust.name) {
        textLatin(doc, trust.name, innerX, y, { align: 'center', width: innerW, size: 9, bold: true })
        y += 14
      }

      textLatin(doc, trust.address, innerX, y, { align: 'center', width: innerW, size: 7.5 })
      y += 22

      textLatin(doc, `Phone: ${trust.phone}`, innerX, y, { align: 'center', width: innerW, size: 8 })
      y += 12

      const metaParts = []
      if (trust.reg_number) metaParts.push(`Reg. No.: ${trust.reg_number}`)
      if (trust.pan_number) metaParts.push(`PAN: ${trust.pan_number}`)
      if (metaParts.length) {
        textLatin(doc, metaParts.join('   |   '), innerX, y, { align: 'center', width: innerW, size: 7 })
        y += 12
      }

      doc.moveTo(innerX, y).lineTo(innerX + innerW, y).lineWidth(1).strokeColor(primary).stroke()
      y += 10

      const titleH = 38
      doc.rect(innerX, y, innerW, titleH).fill(secondary)
      textHindi(doc, 'दान रसीद', innerX, y + 5, { align: 'center', width: innerW, size: 12, color: '#FFFFFF', bold: true })
      textLatin(doc, 'DONATION RECEIPT', innerX, y + 22, {
        align: 'center',
        width: innerW,
        size: 10,
        color: '#FFFFFF',
        bold: true,
      })
      y += titleH + 8

      const receiptRowH = 22
      doc.rect(innerX, y, innerW, receiptRowH).lineWidth(0.5).strokeColor(secondary).stroke()
      doc.moveTo(innerX + innerW / 2, y).lineTo(innerX + innerW / 2, y + receiptRowH).stroke()

      textLatin(doc, `Receipt No.: ${donation.receipt_number}`, innerX + 8, y + 7, {
        width: innerW / 2 - 16,
        bold: true,
        color: secondary,
      })
      textLatin(doc, `Date: ${formatDate(donation.donation_date)}`, innerX + innerW / 2 + 8, y + 7, {
        width: innerW / 2 - 16,
        bold: true,
        color: secondary,
      })
      y += receiptRowH + 10

      textHindi(doc, 'निम्नलिखित दाता से निम्न विवरणानुसार दान प्राप्त हुआ।', innerX, y, {
        width: innerW,
        size: 8,
      })
      y += 12
      textLatin(doc, 'Received with thanks from:', innerX, y, { width: innerW, size: 8 })
      y += 16

      let tableY = y
      tableY = drawTableRow(doc, innerX, tableY, innerW, 'दाता का नाम', donation.donor_name)
      tableY = drawTableRow(doc, innerX, tableY, innerW, 'मोबाइल नंबर', donation.donor_mobile)
      tableY = drawTableRow(doc, innerX, tableY, innerW, 'शहर', donation.donor_city || '-')
      tableY = drawTableRow(doc, innerX, tableY, innerW, 'उद्देश्य', donation.purpose || 'सामान्य दान')
      y = tableY + 10

      const amountBoxH = 86
      doc.rect(innerX, y, innerW, amountBoxH).lineWidth(1.5).strokeColor(primary).stroke()

      textHindi(doc, 'राशि (अंकों में)', innerX + 8, y + 6, { color: secondary, bold: true, size: 8 })
      textLatin(doc, 'Amount in Figures', innerX + 8, y + 16, { color: secondary, size: 7 })

      textLatin(doc, `Rs. ${formatIndianNumber(Number(donation.amount))}/-`, innerX, y + 26, {
        align: 'center',
        width: innerW,
        size: 20,
        color: primary,
        bold: true,
      })

      textHindi(doc, 'राशि (शब्दों में)', innerX + 8, y + 52, { color: secondary, bold: true, size: 7.5 })
      textLatin(doc, 'Amount in Words', innerX + 8, y + 60, { color: secondary, size: 7 })

      const amountWords = amountToHindiWords(Number(donation.amount))
      textHindi(doc, `(${amountWords})`, innerX + 8, y + 70, { width: innerW - 16, size: 8 })
      y += amountBoxH + 8

      const payLabel = paymentModeMap[donation.payment_mode] || donation.payment_mode
      const payLabelHi = paymentModeHindiMap[donation.payment_mode] || payLabel
      textLatin(doc, `Payment Mode: ${payLabel}`, innerX, y, { width: innerW, size: 8 })
      y += 11
      // Never concatenate Latin into textHindi() — PDFKit shows □□□□ for "Cash" etc.
      if (paymentModeHindiMap[donation.payment_mode]) {
        textHindi(doc, `भुगतान विधि: ${payLabelHi}`, innerX, y, { width: innerW, size: 7.5 })
      } else {
        textHindiThenValue(doc, 'भुगतान विधि:', payLabel, innerX, y, { width: innerW, size: 7.5 })
      }
      y += 11
      textHindiThenValue(doc, 'भुगतान तिथि:', formatDate(donation.donation_date), innerX, y, {
        width: innerW,
        size: 7.5,
      })
      y += 12

      if (donation.upi_ref) {
        textLatin(doc, `UPI Reference: ${donation.upi_ref}`, innerX, y, { width: innerW, size: 7.5 })
        y += 11
      }
      if (donation.cheque_number) {
        textLatin(doc, `Cheque No.: ${donation.cheque_number}`, innerX, y, { width: innerW, size: 7.5 })
        y += 11
      }

      if (donation.payment_mode === 'CHEQUE' || donation.payment_mode === 'DD') {
        textLatin(doc, 'Subject to realisation of cheque / demand draft.', innerX, y, {
          width: innerW,
          size: 7,
          color: secondary,
        })
        y += 12
      }

      if (donation.is_80g_eligible && (trust.pan_number || donation.pan_number)) {
        textLatin(doc, 'Eligible for deduction under Section 80G of the Income Tax Act, 1961.', innerX, y, {
          width: innerW,
          size: 7,
        })
        y += 12
      }

      textLatin(doc, 'Amount shall be used for religious and charitable objects of the trust / temple construction.', innerX, y, {
        align: 'center',
        width: innerW,
        size: 7.5,
      })
      y += 24

      const sigW = (innerW - 20) / 3
      const sigs = [
        { en: 'President', hi: 'अध्यक्ष' },
        { en: 'Secretary', hi: 'सचिव' },
        { en: 'Receiver', hi: 'प्राप्तकर्ता' },
      ]
      sigs.forEach((sig, i) => {
        const sx = innerX + 10 + i * sigW
        textLatin(doc, sig.en, sx, y, { width: sigW - 4, align: 'center', size: 7 })
        textHindi(doc, sig.hi, sx, y + 10, { width: sigW - 4, align: 'center', size: 7 })
        doc
          .moveTo(sx + 10, y + 30)
          .lineTo(sx + sigW - 14, y + 30)
          .lineWidth(0.5)
          .strokeColor(COLORS.black)
          .stroke()
      })
      y += 40

      doc.rect(innerX, y, innerW, 44).fill(secondary)
      // Use regular (not bold) Devanagari — bold face can miss glyphs → □□□□ on some hosts.
      // Never mix Latin into this string; fall back if name is empty/mixed/corrupt.
      const blessing =
        nameHi && hasDevanagari(nameHi) && !/[A-Za-z]/.test(nameHi)
          ? `॥ ${nameHi} ॥`
          : '॥ जय श्री कृष्ण ॥'
      textHindi(doc, blessing, innerX, y + 8, {
        align: 'center',
        width: innerW,
        size: 10,
        color: '#FFFFFF',
        bold: false,
      })
      textLatin(doc, 'This is a computer-generated receipt.', innerX, y + 24, {
        align: 'center',
        width: innerW,
        size: 6.5,
        color: '#FFFFFF',
      })
      textLatin(doc, 'Powered by Fastlegal Technologies Pvt Ltd', innerX, y + 33, {
        align: 'center',
        width: innerW,
        size: 6,
        color: '#FFFFFF',
      })

      doc.end()
    } catch (err) {
      reject(err)
    }
  })
}

function drawLeftRuns(doc, text, x, y, opts = {}) {
  const size = opts.size || 8
  const maxRight = x + (opts.width || 400)
  let cursor = x
  for (const run of scriptRuns(text).filter((run) => run.text.length)) {
    if (run.hindi) useHindi(doc, opts.bold)
    else useLatin(doc, opts.bold)
    doc.fillColor(opts.color || COLORS.black).fontSize(size)
    const w = doc.widthOfString(run.text)
    if (cursor + w > maxRight + 1) break
    doc.text(run.text, cursor, y, { lineBreak: false })
    cursor += w
  }
}

function qtyLabel(value) {
  const n = Number(value)
  if (!Number.isFinite(n)) return '—'
  return n.toLocaleString('en-IN', { maximumFractionDigits: 3 })
}

async function generateInKindReceiptBuffer(receipt, trust) {
  return new Promise((resolve, reject) => {
    try {
      const primary = trust.primary_color || COLORS.saffron
      const secondary = trust.secondary_color || COLORS.maroon
      const doc = new PDFDocument({ size: 'A4', margins: { top: 0, bottom: 0, left: 0, right: 0 } })
      const buffers = []
      doc.on('data', (b) => buffers.push(b))
      doc.on('end', () => resolve(Buffer.concat(buffers)))
      doc.on('error', reject)
      registerFonts(doc)

      const pageW = doc.page.width
      const m = 28
      const innerX = m
      const innerW = pageW - 2 * m
      let y = 36

      const paintPage = () => {
        doc.rect(0, 0, pageW, doc.page.height).fill(COLORS.cream)
      }
      paintPage()

      textHindi(doc, 'ॐ', innerX, y, { align: 'center', width: innerW, size: 18, color: primary, bold: true })
      y += 24

      const nameHi = String(trust.name_hindi || '').trim()
      if (nameHi && hasDevanagari(nameHi)) {
        drawCenteredRuns(doc, nameHi, innerX, y, { width: innerW, size: 14, color: secondary })
        y += 20
      }
      if (trust.name) {
        textLatin(doc, trust.name, innerX, y, { align: 'center', width: innerW, size: 10, bold: true })
        y += 14
      }
      if (trust.address) {
        textLatin(doc, trust.address, innerX, y, { align: 'center', width: innerW, size: 8 })
        y += 12
      }
      const metaParts = []
      if (trust.phone) metaParts.push(`Phone: ${trust.phone}`)
      if (trust.reg_number) metaParts.push(`Reg. No.: ${trust.reg_number}`)
      if (trust.pan_number) metaParts.push(`PAN: ${trust.pan_number}`)
      if (metaParts.length) {
        textLatin(doc, metaParts.join('   |   '), innerX, y, { align: 'center', width: innerW, size: 8 })
        y += 14
      }

      const titleH = 40
      doc.rect(innerX, y, innerW, titleH).fill(secondary)
      textHindi(doc, 'वस्तु दान रसीद', innerX, y + 6, {
        align: 'center',
        width: innerW,
        size: 13,
        color: '#FFFFFF',
        bold: true,
      })
      textLatin(doc, 'IN-KIND DONATION RECEIPT', innerX, y + 24, {
        align: 'center',
        width: innerW,
        size: 10,
        color: '#FFFFFF',
        bold: true,
      })
      y += titleH + 8

      textHindi(doc, 'यह नकद रसीद नहीं है। वस्तु दान स्टॉक में दर्ज होता है, रोकड़ बही में नहीं।', innerX, y, {
        width: innerW,
        size: 8,
        color: secondary,
      })
      y += 12
      textLatin(doc, 'This is not a cash receipt. Goods are received into stock and are not entered in the cash book.', innerX, y, {
        width: innerW,
        size: 8,
      })
      y += 16

      const receiptRowH = 22
      doc.rect(innerX, y, innerW, receiptRowH).lineWidth(0.5).strokeColor(secondary).stroke()
      doc.moveTo(innerX + innerW / 2, y).lineTo(innerX + innerW / 2, y + receiptRowH).stroke()
      textLatin(doc, `Receipt No.: ${receipt.receipt_number}`, innerX + 8, y + 6, {
        width: innerW / 2 - 16,
        bold: true,
        color: secondary,
      })
      textLatin(doc, `Date: ${formatDate(receipt.receipt_date)}`, innerX + innerW / 2 + 8, y + 6, {
        width: innerW / 2 - 16,
        bold: true,
        color: secondary,
      })
      y += receiptRowH + 10

      textHindi(doc, 'दाता से वस्तु के रूप में दान प्राप्त हुआ।', innerX, y, { width: innerW, size: 8 })
      y += 12
      textLatin(doc, 'Received in kind from:', innerX, y, { width: innerW, size: 8 })
      y += 14

      y = drawTableRow(doc, innerX, y, innerW, 'दाता का नाम', receipt.donor_name, 130)
      y = drawTableRow(doc, innerX, y, innerW, 'मोबाइल', receipt.donor_mobile || '—', 130)
      y = drawTableRow(doc, innerX, y, innerW, 'शहर', receipt.donor_city || '—', 130)
      y += 12

      textHindi(doc, 'प्राप्त वस्तुएँ', innerX, y, { size: 9, bold: true, color: secondary })
      y += 12
      textLatin(doc, 'Items received', innerX, y, { size: 8, bold: true, color: secondary })
      y += 14

      const cols = [
        { key: 'item', labelHi: 'वस्तु', labelEn: 'Item', w: 150 },
        { key: 'qty', labelHi: 'मात्रा', labelEn: 'Qty', w: 70 },
        { key: 'weight', labelHi: 'वजन', labelEn: 'Weight', w: 70 },
        { key: 'detail', labelHi: 'विवरण', labelEn: 'Details', w: 145 },
        { key: 'value', labelHi: 'मूल्य', labelEn: 'Est. value', w: innerW - 435 },
      ]

      const drawItemHeader = () => {
        const h = 28
        doc.rect(innerX, y, innerW, h).fill(secondary)
        let x = innerX
        for (const col of cols) {
          textHindi(doc, col.labelHi, x + 4, y + 3, { width: col.w - 8, size: 7, color: '#FFFFFF' })
          textLatin(doc, col.labelEn, x + 4, y + 15, { width: col.w - 8, size: 7, color: '#FFFFFF', bold: true })
          x += col.w
        }
        y += h
      }
      drawItemHeader()

      const lines = receipt.lines || []
      for (const line of lines) {
        if (y > 740) {
          doc.addPage()
          paintPage()
          y = 36
          drawItemHeader()
        }
        const rowH = 22
        doc.rect(innerX, y, innerW, rowH).lineWidth(0.4).strokeColor(secondary).stroke()
        const weight =
          line.weight != null && line.weight !== ''
            ? `${qtyLabel(line.weight)} ${line.weight_unit || ''}`.trim()
            : '—'
        const cells = [
          line.stock_item?.name || '—',
          `${qtyLabel(line.quantity)} ${line.stock_item?.unit || ''}`.trim(),
          weight,
          line.description || '—',
          line.estimated_value != null && line.estimated_value !== ''
            ? `Rs. ${formatIndianNumber(Number(line.estimated_value))}`
            : '—',
        ]
        let x = innerX
        cells.forEach((value, index) => {
          drawLeftRuns(doc, String(value), x + 4, y + 6, { width: cols[index].w - 8, size: 8 })
          x += cols[index].w
        })
        y += rowH
      }

      y += 12
      const estimated = receipt.estimated_value != null && receipt.estimated_value !== '' ? Number(receipt.estimated_value) : null
      const boxH = estimated > 0 ? 72 : 48
      if (y + boxH > 760) {
        doc.addPage()
        paintPage()
        y = 36
      }
      doc.rect(innerX, y, innerW, boxH).lineWidth(1.2).strokeColor(primary).stroke()
      textHindi(doc, 'अनुमानित मूल्य', innerX + 8, y + 6, { color: secondary, bold: true, size: 8 })
      textLatin(doc, 'Estimated value (not cash received)', innerX + 8, y + 18, { color: secondary, size: 8 })
      if (estimated > 0) {
        textLatin(doc, `Rs. ${formatIndianNumber(estimated)}/-`, innerX + 8, y + 32, { size: 14, bold: true, color: primary })
        textHindi(doc, amountToHindiWords(estimated), innerX + 8, y + 52, { width: innerW - 16, size: 8 })
      } else {
        textHindi(doc, 'नकद राशि अंकित नहीं', innerX + 8, y + 32, { size: 9, color: secondary })
      }
      y += boxH + 10

      if (receipt.notes) {
        textHindi(doc, 'टिप्पणी', innerX, y, { size: 8, bold: true, color: secondary })
        y += 12
        drawLeftRuns(doc, String(receipt.notes), innerX, y, { width: innerW, size: 8 })
        y += 18
      }

      textHindi(doc, 'यह रसीद केवल वस्तु दान की स्वीकृति है। नकद राशि प्राप्त नहीं हुई।', innerX, y, {
        width: innerW,
        size: 8,
      })
      y += 12
      textLatin(doc, 'This receipt only acknowledges goods received in kind. No cash was received.', innerX, y, {
        width: innerW,
        size: 8,
      })
      y += 28

      const signW = (innerW - 24) / 2
      textLatin(doc, 'Received by', innerX, y, { width: signW, size: 8 })
      textHindi(doc, 'प्राप्तकर्ता', innerX, y + 12, { width: signW, size: 8 })
      textLatin(doc, 'Authorised signatory', innerX + signW + 24, y, { width: signW, size: 8 })
      textHindi(doc, 'अधिकृत हस्ताक्षर', innerX + signW + 24, y + 12, { width: signW, size: 8 })
      y += 36
      doc.moveTo(innerX, y).lineTo(innerX + signW, y).strokeColor(secondary).stroke()
      doc.moveTo(innerX + signW + 24, y).lineTo(innerX + innerW, y).stroke()

      doc.end()
    } catch (err) {
      reject(err)
    }
  })
}

module.exports = { generateReceiptBuffer, generateInKindReceiptBuffer, fontsAvailable: FONTS_AVAILABLE }
