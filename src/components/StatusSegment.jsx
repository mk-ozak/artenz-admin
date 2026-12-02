import { useState } from 'react'
import SmsDialog from './SmsDialog'
import { confirmSmsText, paymentSmsText } from '../lib/sms'

const STATUSES = [
  { value: 'dopyt',     label: 'Nezáväzný dopyt' },
  { value: 'zaloha',    label: 'Čakajúca záloha' },
  { value: 'potvrdene', label: 'Potvrdené' },
]

// Rýchla voľba výšky zálohy (prepnutie na „Čakajúca záloha" bez zadanej zálohy)
const DEPOSIT_PRESETS = [50, 100, 200]

// Ponuka SMS po zmene stavu (text v src/lib/sms.js, odoslanie cez SmsDialog)
const SMS_OFFER = {
  payment: { title: 'Platobné údaje',        question: 'Chceš odoslať SMS s platobnými údajmi?' },
  confirm: { title: 'Potvrdenie rezervácie', question: 'Chceš odoslať SMS s potvrdením rezervácie?' },
}

// Prepínač stavu rezervácie s ochranou potvrdeného stavu a logikou zálohy:
//  - potvrdene → zobrazené len jedno tlačidlo; zmena stavu vyžaduje prepis mena
//  - dopyt/zaloha → kliknutie na „Čakajúca záloha" vyhodnotí pole Záloha:
//      prázdne → ponuka výšky zálohy: Bez zálohy (0 € + Potvrdené + SMS potvrdenia),
//                50/100/200 € (zapíše sumu, Čakajúca záloha + SMS s platobnými údajmi),
//                Iná suma (zmena stavu sa ruší, bez SMS, focus na pole Záloha)
//      0       → rovno Potvrdené + ponuka SMS potvrdenia
//      > 0     → ponuka SMS s platobnými údajmi, stav ostáva Čakajúca záloha
//  - priame „Potvrdené" → nastaví stav + ponuka SMS potvrdenia (prázdna záloha
//    sa najprv spýta „Záloha je nulová?")
//  - každá ponuka SMS: Nie / Áno → okno SmsDialog (kontrola, úprava, ODOSLAŤ);
//    potvrdenie spomenie prijatú zálohu len pri zapísanej platbe (paidAmount > 0)
//  - SMS s platobnými údajmi neodišla (Nie v ponuke alebo Zrušiť v okne) →
//    otázka: ponechať Čakajúca záloha / vrátiť na Nezáväzný dopyt (záloha ostáva)
//  - onChange(next) / onSetDeposit(v) volá rodič — ten okamžite uloží (ak edit)
export default function StatusSegment({
  value,
  onChange,
  deposit = '',
  onSetDeposit = () => {},
  onFocusDeposit = () => {},
  customerName = '',
  phone = '',
  typeLabel = '',
  dateISO = '',
  amount = 0,
  paidAmount = 0,
  hallLabel = '',
  bookingId = null,
  disabled = false,
}) {
  const [unlockOpen, setUnlockOpen] = useState(false)
  const [unlockText, setUnlockText] = useState('')
  // Ponuka SMS (null | 'payment' | 'confirm') a otvorené okno SMS (rovnaké hodnoty)
  const [smsOffer, setSmsOffer]     = useState(null)
  const [smsDialog, setSmsDialog]   = useState(null)
  // Platobná SMS neodišla → otázka, či ponechať Čakajúca záloha
  const [askKeep, setAskKeep]       = useState(false)
  // Suma do SMS zvolená v ponuke zálohy — prekryje prop `amount`, ktorý sa
  // z rodiča vráti až po prepočte formulára
  const [smsAmount, setSmsAmount]   = useState(null)
  // Ponuka výšky zálohy (dopyt → čakajúca záloha bez zadanej zálohy)
  const [askDeposit, setAskDeposit] = useState(false)
  // Dialóg prázdnej zálohy pri priamom potvrdení — drží otázku (null = zatvorený).
  // Áno = záloha 0 + Potvrdené; Nie = vráti na zadanie sumy (focus).
  const [askZero, setAskZero] = useState(null)

  const smsPhone  = phone?.replace(/\s+/g, '') ?? ''
  const canUnlock =
    unlockText.trim() !== '' &&
    unlockText.trim().toLowerCase() === (customerName ?? '').trim().toLowerCase()

  function select(next) {
    if (next === value) return
    const empty = deposit === '' || deposit == null
    if (next === 'zaloha') {
      if (empty) { setAskDeposit(true); return }                   // ponúkni výšku zálohy
      if (Number(deposit) === 0) { confirmBooking(); return }      // vedome bez zálohy → Potvrdené
      onChange('zaloha')                                          // > 0 → SMS, stav Čakajúca záloha
      setSmsAmount(null)
      setSmsOffer('payment')
      return
    }
    if (next === 'potvrdene') {
      if (empty) { setAskZero('Záloha je nulová?'); return }       // spýtaj sa pri priamom potvrdení
      confirmBooking()                                            // záloha zadaná → potvrď
      return
    }
    onChange(next)   // „Nezáväzný dopyt"
  }

  // Potvrdené + ponuka SMS s potvrdením rezervácie
  function confirmBooking() {
    onChange('potvrdene')
    setSmsOffer('confirm')
  }

  // „Bez zálohy" = záloha 0 a rovno Potvrdené
  function pickNoDeposit() {
    setAskDeposit(false)
    onSetDeposit(0)
    confirmBooking()
  }
  // Preset sumy = zapíš zálohu, stav Čakajúca záloha a ponúkni SMS
  function pickDeposit(v) {
    setAskDeposit(false)
    onSetDeposit(v)
    onChange('zaloha')
    setSmsAmount(v)
    setSmsOffer('payment')
  }
  // „Iná suma" = zmena stavu sa ruší, len focus na pole Záloha (bez SMS)
  function pickCustomDeposit() {
    setAskDeposit(false)
    onFocusDeposit()
  }

  // Áno = záloha 0 + Potvrdené
  function confirmZero() {
    setAskZero(null)
    onSetDeposit(0)
    confirmBooking()
  }
  // Nie = zruš prepnutie (stav ostáva), vráť na zadanie výšky zálohy (focus)
  function cancelZero() {
    setAskZero(null)
    onFocusDeposit()
  }

  // Text SMS pre okno — pri otvorení (suma z ponuky zálohy má prednosť)
  function smsText(kind) {
    return kind === 'payment'
      ? paymentSmsText({ typeLabel, dateISO, amount: smsAmount ?? amount, hallLabel })
      : confirmSmsText({ typeLabel, dateISO, hallLabel, paid: Number(paidAmount) > 0 })
  }

  function confirmUnlock() {
    setUnlockOpen(false)
    setUnlockText('')
    onChange('zaloha')
  }

  return (
    <>
      {value === 'potvrdene' ? (
        // Potvrdená rezervácia: jediné tlačidlo, zmena len cez ochranu
        <button
          type="button"
          disabled={disabled}
          onClick={() => { setUnlockText(''); setUnlockOpen(true) }}
          className="w-full px-4 py-2 rounded-lg text-xs font-semibold
                     shadow-[0_2px_10px_rgba(53,77,93,.10)] transition-opacity hover:opacity-90
                     disabled:opacity-60 disabled:cursor-not-allowed"
          style={{ background: '#4cbfb3', color: '#0a2d2a' }}
        >
          Potvrdené
        </button>
      ) : (
        <div className="grid grid-cols-3 rounded-lg bg-white border border-gray-200 p-1
                        shadow-[0_2px_10px_rgba(53,77,93,.10)]">
          {STATUSES.map(s => {
            const active = value === s.value
            return (
              <button
                key={s.value}
                type="button"
                disabled={disabled}
                onClick={() => select(s.value)}
                className={`px-1 py-2 rounded-md text-xs font-semibold truncate transition-colors
                            disabled:opacity-60 disabled:cursor-not-allowed
                            ${active ? '' : 'text-gray-600 hover:text-gray-900'}`}
                style={active ? { background: '#4cbfb3', color: '#0a2d2a' } : undefined}
              >
                {s.label}
              </button>
            )
          })}
        </div>
      )}

      {/* Ochrana zmeny potvrdeného stavu */}
      {unlockOpen && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 px-4">
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-sm overflow-hidden">
            <div className="px-5 py-4" style={{ background: '#354d5d' }}>
              <h2 className="font-semibold text-sm" style={{ color: '#ddeef6' }}>Zmena stavu</h2>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-sm text-gray-700">
                Rezervácia už bola označená ako potvrdená. Ak chceš meniť stav,
                prepíš názov rezervácie:{' '}
                <span className="font-semibold text-gray-900">{customerName}</span>
              </p>
              <input
                autoFocus
                type="text"
                value={unlockText}
                onChange={e => setUnlockText(e.target.value)}
                placeholder="Názov rezervácie"
                className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm
                  focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
              />
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => setUnlockOpen(false)}
                  className="flex-1 px-4 py-2.5 border border-gray-300 text-gray-700 text-sm
                    font-medium rounded-lg hover:bg-gray-50 transition-colors"
                >
                  Zrušiť
                </button>
                <button
                  type="button"
                  disabled={!canUnlock}
                  onClick={confirmUnlock}
                  className="flex-1 px-4 py-2.5 text-sm font-bold rounded-lg transition-opacity
                    hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed"
                  style={{ background: '#4cbfb3', color: '#0a2d2a' }}
                >
                  Zmeniť stav
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Ponuka SMS po zmene stavu: platobné údaje (→ Čakajúca záloha)
          alebo potvrdenie rezervácie (→ Potvrdené) */}
      {smsOffer && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 px-4">
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-sm overflow-hidden">
            <div className="px-5 py-4" style={{ background: '#354d5d' }}>
              <h2 className="font-semibold text-sm" style={{ color: '#ddeef6' }}>{SMS_OFFER[smsOffer].title}</h2>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-sm text-gray-700">{SMS_OFFER[smsOffer].question}</p>
              {!smsPhone && (
                <p className="text-xs text-amber-700 bg-amber-50 border border-amber-200 px-3 py-2 rounded-lg">
                  Rezervácia nemá telefónne číslo — SMS sa nedá pripraviť.
                </p>
              )}
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => { if (smsOffer === 'payment') setAskKeep(true); setSmsOffer(null) }}
                  className="flex-1 px-4 py-2.5 border border-gray-300 text-gray-700 text-sm
                    font-medium rounded-lg hover:bg-gray-50 transition-colors"
                >
                  Nie
                </button>
                {smsPhone && (
                  <button
                    type="button"
                    onClick={() => { setSmsDialog(smsOffer); setSmsOffer(null) }}
                    className="flex-1 px-4 py-2.5 text-sm font-bold rounded-lg text-center
                      transition-opacity hover:opacity-90"
                    style={{ background: '#4cbfb3', color: '#0a2d2a' }}
                  >
                    Áno, pripraviť SMS
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Okno SMS — kontrola a úprava textu, odoslanie cez bránu */}
      {smsDialog && (
        <SmsDialog
          title={SMS_OFFER[smsDialog].title}
          phone={smsPhone}
          text={smsText(smsDialog)}
          bookingId={bookingId}
          customerName={customerName}
          kind={smsDialog}
          onClose={result => {
            if (smsDialog === 'payment' && result === 'cancel') setAskKeep(true)
            setSmsDialog(null)
          }}
        />
      )}

      {/* Platobná SMS neodišla — ponechať stav, alebo vrátiť na dopyt */}
      {askKeep && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 px-4">
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-sm overflow-hidden">
            <div className="px-5 py-4" style={{ background: '#354d5d' }}>
              <h2 className="font-semibold text-sm" style={{ color: '#ddeef6' }}>Stav rezervácie</h2>
            </div>
            <div className="p-5 space-y-3">
              <p className="text-sm text-gray-700">
                SMS s platobnými údajmi sa neodoslala. Aký stav má rezervácia mať?
              </p>
              <button
                type="button"
                onClick={() => setAskKeep(false)}
                className="w-full px-4 py-2.5 text-sm font-bold rounded-lg transition-opacity hover:opacity-90"
                style={{ background: '#4cbfb3', color: '#0a2d2a' }}
              >
                Ponechať Čakajúca záloha
              </button>
              <button
                type="button"
                onClick={() => { setAskKeep(false); onChange('dopyt') }}
                className="w-full px-4 py-2.5 border border-gray-300 text-gray-700 text-sm
                  font-medium rounded-lg hover:bg-gray-50 transition-colors"
              >
                Vrátiť na Nezáväzný dopyt
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Ponuka výšky zálohy (prepnutie na „Čakajúca záloha" bez zadanej zálohy) */}
      {askDeposit && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 px-4">
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-sm overflow-hidden">
            <div className="px-5 py-4" style={{ background: '#354d5d' }}>
              <h2 className="font-semibold text-sm" style={{ color: '#ddeef6' }}>Výška zálohy</h2>
            </div>
            <div className="p-5 space-y-3">
              <p className="text-sm text-gray-700">Akú zálohu dohodneš?</p>

              <button
                type="button"
                onClick={pickNoDeposit}
                className="w-full px-4 py-2.5 border border-gray-300 text-gray-700 text-sm
                  font-medium rounded-lg hover:bg-gray-50 transition-colors"
              >
                Bez zálohy
              </button>

              <div className="grid grid-cols-3 gap-3">
                {DEPOSIT_PRESETS.map(v => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => pickDeposit(v)}
                    className="px-2 py-2.5 text-sm font-bold rounded-lg transition-opacity hover:opacity-90"
                    style={{ background: '#4cbfb3', color: '#0a2d2a' }}
                  >
                    {v} €
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={pickCustomDeposit}
                className="w-full px-4 py-2.5 border border-red-300 text-red-600 text-sm
                  font-medium rounded-lg hover:bg-red-50 transition-colors"
              >
                Iná suma
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Prázdna záloha pri prepnutí na „Čakajúca záloha" / „Potvrdené" */}
      {askZero && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 px-4">
          <div className="bg-white rounded-xl shadow-2xl w-full max-w-sm overflow-hidden">
            <div className="px-5 py-4" style={{ background: '#354d5d' }}>
              <h2 className="font-semibold text-sm" style={{ color: '#ddeef6' }}>{askZero}</h2>
            </div>
            <div className="p-5 space-y-4">
              <p className="text-sm text-gray-700">
                Záloha nie je zadaná. Ak potvrdíš, zapíše sa záloha 0 €.
              </p>
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={cancelZero}
                  className="flex-1 px-4 py-2.5 border border-gray-300 text-gray-700 text-sm
                    font-medium rounded-lg hover:bg-gray-50 transition-colors"
                >
                  Nie, zadám zálohu
                </button>
                <button
                  type="button"
                  onClick={confirmZero}
                  className="flex-1 px-4 py-2.5 text-sm font-bold rounded-lg text-center
                    transition-opacity hover:opacity-90"
                  style={{ background: '#4cbfb3', color: '#0a2d2a' }}
                >
                  Áno
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
