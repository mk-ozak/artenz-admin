// Platobné údaje firmy (SMS so zálohou, vyúčtovanie) a QR kód na platbu
// PAY by square — slovenský štandard, ktorý čítajú všetky SK bankové appky.
// Knižnice QR (bysquare, qrcode-generator) sa načítajú až pri vytváraní QR
// (PNG / tlač A4 vyúčtovania), úvodné načítanie appky nezaťažujú.

export const PAYEE_NAME = 'MARTENZ, s.r.o.'
// IBAN bez medzier (ľahšie kopírovanie zo SMS do bankovej appky)
export const PAYEE_IBAN = 'SK0909000000005144434708'

// Variabilný symbol = dátum akcie RRRRMMDD (záloha aj doplatok)
export const variableSymbolOf = dateISO => (dateISO ?? '').replaceAll('-', '')

// IBAN po štvoriciach na čítanie z papiera: „SK09 0900 0000 …"
export const ibanText = iban => iban.replace(/(.{4})(?=.)/g, '$1 ')

// QR kód platby → { size, dark(riadok, stĺpec) } (bez okraja).
//   amount € (na centy), vs variabilný symbol, note správa pre príjemcu
//   (diakritiku knižnica odstráni — niektoré banky ju nečítajú)
export async function paymentQr({ amount, vs, note }) {
  const [{ encode, PaymentOptions, CurrencyCode }, { default: qrcode }] = await Promise.all([
    import('bysquare/pay'),
    import('qrcode-generator'),
  ])
  const text = encode({
    payments: [{
      type:           PaymentOptions.PaymentOrder,
      amount:         Math.round(amount * 100) / 100,
      currencyCode:   CurrencyCode.EUR,
      variableSymbol: vs,
      paymentNote:    note,
      beneficiary:    { name: PAYEE_NAME },
      bankAccounts:   [{ iban: PAYEE_IBAN }],
    }],
  })
  // Reťazec PAY by square obsahuje len 0–9 a A–V → alfanumerický QR (menší)
  const qr = qrcode(0, 'M')
  qr.addData(text, 'Alphanumeric')
  qr.make()
  return { text, size: qr.getModuleCount(), dark: (r, c) => qr.isDark(r, c) }
}

// QR ako SVG (tlač A4) — biely okraj 4 moduly, ako vyžaduje norma QR
export function qrSvg({ size, dark }, quiet = 4) {
  const n = size + 2 * quiet
  let d = ''
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (dark(r, c)) d += `M${c + quiet} ${r + quiet}h1v1h-1z`
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges">` +
    `<rect width="${n}" height="${n}" fill="#fff"/><path d="${d}" fill="#000"/></svg>`
}
