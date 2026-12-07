// Dopyty z webu — číselníky a formátovanie.
// Sekcia je zámerne oddelená od rezervácií: žiadne prepojenie na bookings
// v databáze, vlastné stavy aj vlastný zoznam typov akcií. Jediný most je
// jednosmerné predvyplnenie novej rezervácie (inquiryToBookingPrefill).

import { formatDateSkYear, formatTimestampSkYear } from '../utils/format'
import { DEFAULT_EVENT_TYPE } from './eventTypes'
import { toISO } from '../utils/diaryWeeks'

// Triedy sú vypísané celé, nie skladané z premenných — Tailwind hľadá
// v zdrojáku úplné názvy tried.
export const INQUIRY_STATUSES = [
  { value: 'new',      label: 'Nové',      bg: 'bg-inq-new',      ink: 'text-inq-new-ink',      dot: 'bg-inq-new-ink' },
  { value: 'read',     label: 'Prečítané', bg: 'bg-inq-read',     ink: 'text-inq-read-ink',     dot: 'bg-inq-read-ink' },
  { value: 'answered', label: 'Vybavené',  bg: 'bg-inq-answered', ink: 'text-inq-answered-ink', dot: 'bg-inq-answered-ink' },
  { value: 'archived', label: 'Archív',    bg: 'bg-inq-archived', ink: 'text-inq-archived-ink', dot: 'bg-inq-archived-ink' },
  { value: 'spam',     label: 'Spam',      bg: 'bg-inq-spam',     ink: 'text-inq-spam-ink',     dot: 'bg-inq-spam-ink' },
]

export const STATUS_BY_VALUE = Object.fromEntries(INQUIRY_STATUSES.map(s => [s.value, s]))

// Typy akcií z webového formulára — vlastný zoznam, nesúvisí s typmi rezervácií
export const INQUIRY_TYPE_LABEL = {
  svadba:    'Svadba',
  oslava:    'Oslava',
  stuzkova:  'Stužková',
  kar:       'Kar',
  firemna:   'Firemná akcia',
  posedenie: 'Posedenie',
  ine:       'Iné',
}

export function typeLabel(value) {
  return INQUIRY_TYPE_LABEL[value] ?? 'Iné'
}

// Dátum akcie; prázdny = dopyt ho neuviedol
export function eventDateLabel(dateStr) {
  return dateStr ? formatDateSkYear(dateStr) : 'bez dátumu'
}

// Kedy dopyt prišiel — dátum aj čas
export function arrivedLabel(ts) {
  if (!ts) return ''
  const time = new Date(ts).toLocaleTimeString('sk-SK', { hour: '2-digit', minute: '2-digit' })
  return `${formatTimestampSkYear(ts)}, ${time}`
}

// Odkazy na kontakt — e-mail s predvyplneným predmetom
export function telHref(phone) {
  return `tel:${(phone ?? '').replace(/\s+/g, '')}`
}

export function mailtoHref(inq) {
  const subject = `ARTENZ — Váš dopyt (${typeLabel(inq.event_type)}, ${eventDateLabel(inq.event_date)})`
  return `mailto:${inq.email}?subject=${encodeURIComponent(subject)}`
}

// Typ akcie z webu → typ rezervácie (eventTypes). „Iné" = predvolený typ.
const INQUIRY_TO_BOOKING_TYPE = {
  svadba:    'svadba',
  oslava:    'oslava',
  stuzkova:  'stuzkova',
  kar:       'kar',
  firemna:   'firemka',
  posedenie: 'posedenie',
}

// Predvyplnenie okna „Nová rezervácia" z dopytu. Sálu dopyt nemá — vyberá
// sa ručne; dátum v minulosti alebo chýbajúci ostane prázdny. E-mail ide do
// Poznámok (rezervácia nemá pole e-mail), správa z dopytu sa nekopíruje.
export function inquiryToBookingPrefill(inq) {
  const today = toISO(new Date())
  const email = inq.email?.trim()
  return {
    customerName:   inq.name ?? '',
    phone:          inq.phone ?? '',
    type:           INQUIRY_TO_BOOKING_TYPE[inq.event_type] ?? DEFAULT_EVENT_TYPE,
    date:           inq.event_date && inq.event_date >= today ? inq.event_date : '',
    expectedGuests: inq.guests ?? '',
    decoration:     email ? `E-mail: ${email}` : '',
  }
}

// Riadok do internej poznámky po vytvorení rezervácie z dopytu,
// napr. „Rezervácia vytvorená 7. 12. 2026 – ARTENZ PLUS, 14. 2. 2027"
function numericDate(d) {
  return `${d.getDate()}. ${d.getMonth() + 1}. ${d.getFullYear()}`
}

export function bookingCreatedNote(venueLabel, dateStr) {
  const eventDate = numericDate(new Date(dateStr + 'T00:00:00'))
  return `Rezervácia vytvorená ${numericDate(new Date())} – ${venueLabel}, ${eventDate}`
}
