// Vyúčtovanie pre zákazníka — spoločný model pre PNG a tlač A4 (SMS má vlastný
// text v lib/sms.js) a vykreslenie PNG. Riadky a sumy berie z settlementOf
// (lib/settlement) → rovnaké čísla ako blok Vyúčtovanie v detaile.
import { DAYS_LONG } from './format'
import { eurText, paidPaymentsOf, settlementLines } from '../lib/settlement'
import { PAYEE_IBAN, PAYEE_NAME, ibanText, paymentQr, variableSymbolOf } from '../lib/payment'

// „12. 6. 2027"
export const numDate = iso => {
  const [y, m, d] = (iso ?? '').split('-')
  return y && m && d ? `${Number(d)}. ${Number(m)}. ${y}` : ''
}

// „Sobota 12. 6. 2027"
const longDate = iso => (iso ? `${DAYS_LONG[new Date(`${iso}T00:00:00`).getDay()]} ${numDate(iso)}` : '')

// Veta nad platobnými údajmi (PNG aj A4)
export const PAY_INTRO = 'Doplatok môžete uhradiť v hotovosti alebo prevodom:'

// Model vyúčtovania. QR kód na platbu (PAY by square) len pri doplatku.
//   booking — riadok bookings, st — settlementOf(booking, cold)
export async function settlementDocOf({ booking, st, typeLabel, hallLabel }) {
  const vs = variableSymbolOf(booking.date)
  const remaining = st.remaining
  const qr = remaining > 0
    ? await paymentQr({ amount: remaining, vs, note: `Doplatok ${typeLabel} ${numDate(booking.date)}` })
    : null
  return {
    title:     `${typeLabel} – ${booking.customer_name ?? ''}`,
    place:     hallLabel,
    dateISO:   booking.date,
    dateText:  longDate(booking.date),
    lines:     settlementLines(st),
    total:     st.total,
    payments:  paidPaymentsOf(st.payments).map(p => ({ date: numDate(p.date), amount: Number(p.amount) })),
    remaining,
    pay: remaining > 0
      ? [['Príjemca', PAYEE_NAME], ['IBAN', ibanText(PAYEE_IBAN)], ['Variabilný symbol', vs], ['Suma', eurText(remaining)]]
      : [],
    qr,
  }
}

// ── PNG ─────────────────────────────────────────────────────────────────
// Šírka 1080 px (ostrý obrázok na mobile), výška podľa obsahu.

const W   = 1080
const PAD = 64
const FONT = 'Roboto, "Segoe UI", -apple-system, "Helvetica Neue", Arial, sans-serif'
const C = {
  dark: '#1a2830', muted: '#6a8898', line: '#e0e8ec', teal: '#2a8d83',
  amber: '#a87d20', band: '#354d5d', box: '#f4f7f9',
}

const loadImage = src => new Promise(resolve => {
  const img = new Image()
  img.onload  = () => resolve(img)
  img.onerror = () => resolve(null)
  img.src = src
})

// Text do šírky po slovách → riadky
function wrap(ctx, text, maxW) {
  const lines = []
  let cur = ''
  for (const word of String(text ?? '').split(/\s+/)) {
    const next = cur ? `${cur} ${word}` : word
    if (!cur || ctx.measureText(next).width <= maxW) cur = next
    else { lines.push(cur); cur = word }
  }
  lines.push(cur)
  return lines
}

// Vykreslenie (draw = false len zmeria výšku) → výška obrázka
function paint(ctx, doc, logo, draw) {
  const font = (weight, size) => { ctx.font = `${weight} ${size}px ${FONT}` }
  const text = (t, x, y, color = C.dark, align = 'left') => {
    if (!draw) return
    ctx.fillStyle = color
    ctx.textAlign = align
    ctx.fillText(t, x, y)
  }
  const rule = (y, color = C.line, h = 2) => {
    if (!draw) return
    ctx.fillStyle = color
    ctx.fillRect(PAD, y, W - 2 * PAD, h)
  }
  ctx.textBaseline = 'alphabetic'
  if (draw) { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, ctx.canvas.height) }

  // Hlavička: tmavý pruh, biele logo a nadpis
  const BAND = 200
  if (draw) {
    ctx.fillStyle = C.band
    ctx.fillRect(0, 0, W, BAND)
    if (logo) {
      const lh = 110
      ctx.drawImage(logo, PAD - 8, (BAND - lh) / 2, logo.width * lh / logo.height, lh)
    }
  }
  font(700, 40)
  if ('letterSpacing' in ctx) ctx.letterSpacing = '6px'
  text('VYÚČTOVANIE', W - PAD, BAND / 2 + 14, '#ffffff', 'right')
  if ('letterSpacing' in ctx) ctx.letterSpacing = '0px'

  // Akcia, sála, dátum
  let y = BAND + 24
  font(700, 40)
  for (const l of wrap(ctx, doc.title, W - 2 * PAD)) { y += 50; text(l, PAD, y) }
  y += 44
  font(400, 30)
  text([doc.place, doc.dateText].filter(Boolean).join(' · '), PAD, y, C.muted)
  y += 28
  rule(y)

  // Riadky: názov (môže sa zalomiť) a pod ním „45 × 25 €", vpravo suma
  const SUM_W = 220
  for (const l of doc.lines) {
    // vedľajší riadok (Deti bez jedla × 0 €): menším písmom, sivo, v jednom riadku
    if (l.minor) {
      y += 40
      font(400, 26)
      text(`${l.label} · ${l.detail}`, PAD, y, C.muted)
      text(eurText(l.sum), W - PAD, y, C.muted, 'right')
      y += 18
      rule(y)
      continue
    }
    y += 48
    font(600, 32)
    const label = wrap(ctx, l.label, W - 2 * PAD - SUM_W - 24)
    label.forEach((t, i) => text(t, PAD, y + i * 40))
    font(700, 32)
    text(eurText(l.sum), W - PAD, y, C.dark, 'right')
    y += (label.length - 1) * 40
    if (l.detail) {
      y += 38
      font(400, 26)
      text(l.detail, PAD, y, C.muted)
    }
    y += 22
    rule(y)
  }

  // Spolu, zálohy
  y += 58
  font(700, 36)
  text('Spolu', PAD, y)
  text(eurText(doc.total), W - PAD, y, C.dark, 'right')
  for (const p of doc.payments) {
    y += 46
    font(400, 28)
    text(`Záloha ${p.date}`, PAD, y, C.muted)
    text(`−${eurText(p.amount)}`, W - PAD, y, C.muted, 'right')
  }
  y += 30
  rule(y, C.dark, 3)

  // Doplatok / preplatok
  y += 66
  font(700, 44)
  if (doc.remaining > 0) {
    text('Zostáva doplatiť', PAD, y)
    text(eurText(doc.remaining), W - PAD, y, C.teal, 'right')
  } else if (doc.remaining < 0) {
    text('Preplatok — vrátime', PAD, y, C.amber)
    text(eurText(-doc.remaining), W - PAD, y, C.amber, 'right')
  } else {
    text('Všetko je uhradené', PAD, y, C.teal)
  }

  // Platba: hotovosť alebo prevod — údaje vľavo, QR vpravo
  if (doc.pay.length) {
    y += 44
    const BOX_PAD = 36
    const QR      = 300
    const infoW   = W - 2 * PAD - 2 * BOX_PAD - QR - 28
    const top     = y

    // výška textu vľavo (meria sa rovnako ako sa kreslí)
    let ty = top + BOX_PAD
    font(700, 28)
    const intro = wrap(ctx, PAY_INTRO, infoW)
    const introY = ty
    ty += intro.length * 38
    const rows = doc.pay.map(([label, value]) => {
      const r = { label, value, y: ty + 30 }
      ty += 30 + 40 + 10
      return r
    })
    const qrCaption = top + BOX_PAD + QR + 34
    const bottom = Math.max(ty, qrCaption) + BOX_PAD - 10

    if (draw) {
      ctx.fillStyle = C.box
      ctx.beginPath()
      if (ctx.roundRect) ctx.roundRect(PAD, top, W - 2 * PAD, bottom - top, 20)
      else ctx.rect(PAD, top, W - 2 * PAD, bottom - top)
      ctx.fill()
    }
    font(700, 28)
    intro.forEach((t, i) => text(t, PAD + BOX_PAD, introY + 30 + i * 38))
    for (const r of rows) {
      font(400, 24)
      text(r.label, PAD + BOX_PAD, r.y + 10, C.muted)
      font(600, 30)
      text(r.value, PAD + BOX_PAD, r.y + 48)
    }

    // QR: biely štvorec s okrajom 4 moduly, celé pixely na modul (ostrý)
    if (doc.qr) {
      const qx = W - PAD - BOX_PAD - QR
      const qy = top + BOX_PAD
      const n  = doc.qr.size + 8
      const m  = Math.floor(QR / n)
      const off = Math.floor((QR - m * n) / 2)
      if (draw) {
        ctx.fillStyle = '#ffffff'
        ctx.fillRect(qx, qy, QR, QR)
        ctx.fillStyle = '#000000'
        for (let r = 0; r < doc.qr.size; r++) {
          for (let c = 0; c < doc.qr.size; c++) {
            if (doc.qr.dark(r, c)) ctx.fillRect(qx + off + (c + 4) * m, qy + off + (r + 4) * m, m, m)
          }
        }
      }
      font(400, 22)
      text('Naskenujte v bankovej appke', qx + QR / 2, qrCaption, C.muted, 'center')
    }
    y = bottom
  } else {
    y += 20
  }

  return y + PAD
}

// Vyúčtovanie ako PNG (canvas)
export async function renderSettlementPng(doc) {
  try { await document.fonts?.load(`700 32px ${FONT}`, 'čČžŽľĽšŠťŤňďáéíóúýô€−') } catch { /* systémové písmo */ }
  const logo    = await loadImage('/artenz_logo.png')
  const measure = document.createElement('canvas').getContext('2d')
  const height  = Math.ceil(paint(measure, doc, logo, false))
  const canvas  = document.createElement('canvas')
  canvas.width  = W
  canvas.height = height
  paint(canvas.getContext('2d'), doc, logo, true)
  return canvas
}
