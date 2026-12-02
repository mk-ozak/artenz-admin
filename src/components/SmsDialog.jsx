import { useEffect, useRef, useState } from 'react'
import { IconCheck, IconLoader2 } from '@tabler/icons-react'
import { SMS_MAX, isAndroid, sendSms, smsHref, smsParts } from '../lib/sms'

// Okno „Poslať SMS" — text sa vždy najprv ukáže na kontrolu a úpravu, nič
// neodíde bez kliknutia.
//   ODOSLAŤ           = brána BulkGate z firemného čísla (api/sms.js); záznam
//                       pribudne do Histórie rezervácie a Logov
//   „otvoriť v mobile" = len Android: SMS appka mobilu s tým istým (aj
//                       upraveným) textom — zadarmo, ostane v konverzácii
// kind: 'payment' | 'confirm' | 'contact' (pri kontaktnej SMS sa text dopisuje
// → kurzor na koniec). Všetky tlačidlá type="button" (okno býva vo formulári).
// onClose(result): 'sent' (odišla cez bránu) | 'mobile' (otvorená v mobile) |
// 'cancel' (Zrušiť — SMS neodišla).
export default function SmsDialog({
  title = 'Poslať SMS',
  phone,
  text = '',
  bookingId = null,
  customerName = '',
  kind = 'other',
  onClose,
  onSent = () => {},
}) {
  const [body, setBody]       = useState(text)
  const [sending, setSending] = useState(false)
  const [error, setError]     = useState('')
  const [sent, setSent]       = useState(null)   // počet častí odoslanej SMS
  const areaRef = useRef(null)

  const length   = [...body].length
  const parts    = smsParts(body)
  const tooLong  = length > SMS_MAX
  const canSend  = !!phone && body.trim() !== '' && !tooLong && !sending

  // Kontaktná SMS: kurzor na koniec, aby sa dalo hneď písať
  useEffect(() => {
    if (kind !== 'contact') return
    const el = areaRef.current
    if (!el) return
    el.focus()
    el.setSelectionRange(el.value.length, el.value.length)
  }, [kind])

  // Po odoslaní krátko ukáž potvrdenie a zavri
  useEffect(() => {
    if (sent == null) return
    const t = setTimeout(() => onClose('sent'), 1500)
    return () => clearTimeout(t)
  }, [sent, onClose])

  async function handleSend() {
    if (!canSend) return
    setSending(true)
    setError('')
    try {
      const res = await sendSms({ phone, text: body, bookingId, customerName, kind })
      setSent(res.parts ?? parts)
      onSent(res)
    } catch (e) {
      setError(e.message)
    } finally {
      setSending(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 px-4"
      onClick={e => e.stopPropagation()}
    >
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-sm overflow-hidden">
        <div className="px-5 py-4" style={{ background: '#354d5d' }}>
          <h2 className="font-semibold text-sm" style={{ color: '#ddeef6' }}>{title}</h2>
          <p className="text-xs mt-0.5" style={{ color: '#9fbccb' }}>
            Komu: <span className="font-semibold tabular-nums">{phone || '—'}</span>
          </p>
        </div>

        <div className="p-5 space-y-3">
          <div>
            <textarea
              ref={areaRef}
              value={body}
              onChange={e => { setBody(e.target.value); setError('') }}
              disabled={sending || sent != null}
              rows={7}
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm leading-snug resize-none
                focus:outline-none focus:ring-2 focus:ring-[#4cbfb3] focus:border-transparent
                disabled:bg-gray-50 disabled:text-gray-500"
            />
            <p className={`mt-1 text-[11px] text-right tabular-nums
                           ${tooLong ? 'text-[#c53a3f] font-semibold' : 'text-gray-400'}`}>
              {length} znakov · {parts} SMS{tooLong && ` — najviac ${SMS_MAX} znakov`}
            </p>
          </div>

          {!phone && (
            <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 px-3 py-2 rounded-lg">
              Rezervácia nemá telefónne číslo — SMS sa nedá odoslať.
            </p>
          )}
          {error && (
            <p className="text-xs text-red-600 bg-red-50 border border-red-200 px-3 py-2 rounded-lg">
              {error}
            </p>
          )}

          {sent != null ? (
            <p className="flex items-center justify-center gap-1.5 py-2.5 text-sm font-semibold text-[#2a8d83]">
              <IconCheck size={18} />
              SMS odoslaná ({sent} {sent === 1 ? 'časť' : sent < 5 ? 'časti' : 'častí'})
            </p>
          ) : (
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => onClose('cancel')}
                disabled={sending}
                className="px-3 py-2.5 border border-gray-300 text-gray-700 text-sm font-medium
                  rounded-lg hover:bg-gray-50 transition-colors disabled:opacity-50"
              >
                Zrušiť
              </button>
              {isAndroid() && phone && (
                <a
                  href={smsHref(phone, body)}
                  onClick={() => onClose('mobile')}
                  className="ml-auto px-1 whitespace-nowrap text-sm font-medium text-[#4a6bb8] underline
                    underline-offset-2 hover:text-[#354d5d]"
                >
                  otvoriť v mobile
                </a>
              )}
              <button
                type="button"
                onClick={handleSend}
                disabled={!canSend}
                className="flex-1 min-w-[104px] px-4 py-3 text-sm font-bold tracking-wide rounded-lg
                  flex items-center justify-center gap-2 transition-opacity
                  hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed"
                style={{ background: '#4cbfb3', color: '#0a2d2a' }}
              >
                {sending && <IconLoader2 size={16} className="animate-spin" />}
                ODOSLAŤ
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
