// PLESY 2027 — evidencia predaja lístkov (tabuľka ball_tickets).
// Plesy a kapacita sú natvrdo tu; ďalší ples = nový riadok v BALLS.

export const BALLS = [
  { value: '2027-01-23', label: '23. 1. 2027' },
  { value: '2027-02-05', label: '5. 2. 2027' },
]

// Plná kapacita jedného plesu (miest)
export const BALL_CAPACITY = 130

// Predvoľby poľa Zdroj (ukladá sa text, ako je tu)
export const BALL_SOURCES = ['Telefonát', 'SMS', 'Mail', 'Osobne', 'Messenger', 'Business Suite']

export function emptyTicketForm(ballDate = BALLS[0].value) {
  return { ball_date: ballDate, name: '', tickets: '', source: '', contact: '' }
}

// Riadok z DB → formulár (prázdne = '', nikdy || — vedomá 0 ostane)
export function ticketToForm(row) {
  return {
    ball_date: row.ball_date,
    name:      row.name    ?? '',
    tickets:   row.tickets ?? '',
    source:    row.source  ?? '',
    contact:   row.contact ?? '',
  }
}

// Formulár → riadok do DB. Nič sa nekontroluje: prázdne pole = NULL,
// počet lístkov sa len zaokrúhli na celé (stĺpec je int).
export function formToTicket(f) {
  const t = String(f.tickets ?? '').trim().replace(',', '.')
  const n = t === '' ? null : Math.round(Number(t))
  const text = v => (String(v ?? '').trim() || null)
  return {
    ball_date: f.ball_date,
    name:      text(f.name),
    tickets:   Number.isFinite(n) ? n : null,
    source:    text(f.source),
    contact:   text(f.contact),
  }
}

// Formulár bez jediného vyplneného poľa (okrem plesu) — nepridávať
export function isTicketFormEmpty(f) {
  return ['name', 'tickets', 'source', 'contact'].every(k => String(f[k] ?? '').trim() === '')
}

export function sumTickets(rows) {
  return rows.reduce((s, r) => s + (r.tickets ?? 0), 0)
}
