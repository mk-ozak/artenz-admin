import { useEffect, useRef, useState } from 'react'
import { IconPlus, IconTrash } from '@tabler/icons-react'
import { supabase } from '../../lib/supabase'
import { AWAY_KEY, normalizeAwayPeriods } from '../../lib/awayPeriods'
import { toISO } from '../../utils/diaryWeeks'
import { formatDateSkYear } from '../../utils/format'

const inputCls = 'w-full border border-gray-300 rounded-lg px-3 py-2 text-sm bg-white ' +
                 'focus:outline-none focus:ring-2 focus:ring-indigo-500'

// Počet dní obdobia vrátane prvého aj posledného
function dayCount(from, to) {
  const ms = new Date(to + 'T00:00:00') - new Date(from + 'T00:00:00')
  return Math.round(ms / 86400000) + 1
}

function daysLabel(n) {
  return n === 1 ? '1 deň' : n < 5 ? `${n} dni` : `${n} dní`
}

// Nastavenia → Diár: obdobia „sme preč" (v diári bledomodré dni)
export default function AwayPeriods() {
  const todayISO = toISO(new Date())

  const [periods, setPeriods] = useState([])
  const [loading, setLoading] = useState(true)
  const [from,    setFrom]    = useState('')
  const [to,      setTo]      = useState('')
  const [stav,    setStav]    = useState('')
  const [formErr, setFormErr] = useState('')

  const [confirmIdx, setConfirmIdx] = useState(null)
  const confirmTimer = useRef(null)

  useEffect(() => {
    let alive = true
    supabase
      .from('app_settings')
      .select('value')
      .eq('key', AWAY_KEY)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!alive) return
        if (error) setStav('Chyba pri načítaní: ' + error.message)
        setPeriods(normalizeAwayPeriods(data?.value))
        setLoading(false)
      })
    return () => { alive = false; clearTimeout(confirmTimer.current) }
  }, [])

  // Uloží celý zoznam; pri chybe vráti predošlý stav
  async function save(next) {
    const prev = periods
    setPeriods(next)
    setStav('Ukladám…')
    const { error } = await supabase
      .from('app_settings')
      .upsert({ key: AWAY_KEY, value: next }, { onConflict: 'key' })
    if (error) {
      setPeriods(prev)
      setStav('Chyba pri ukladaní: ' + error.message)
      return false
    }
    setStav('Uložené ✓')
    return true
  }

  // Výber „Od" posunie „Do", ak je prázdne alebo pred ním (kalendár „Do" sa otvorí na správnom mesiaci)
  function changeFrom(v) {
    setFrom(v)
    setFormErr('')
    if (v && (!to || to < v)) setTo(v)
  }

  async function handleAdd(e) {
    e.preventDefault()
    if (!from) { setFormErr('Vyber dátum Od.'); return }
    const end = to || from
    if (end < from) { setFormErr('Dátum Do je pred dátumom Od.'); return }
    if (periods.some(p => p.from === from && p.to === end)) {
      setFormErr('Toto obdobie už je v zozname.')
      return
    }
    setFormErr('')
    const ok = await save(normalizeAwayPeriods([...periods, { from, to: end }]))
    if (ok) { setFrom(''); setTo('') }
  }

  // Prvý klik = potvrdenie (~4 s), druhý = vymazanie
  function handleDelete(idx) {
    if (confirmIdx !== idx) {
      setConfirmIdx(idx)
      clearTimeout(confirmTimer.current)
      confirmTimer.current = setTimeout(() => setConfirmIdx(null), 4000)
      return
    }
    clearTimeout(confirmTimer.current)
    setConfirmIdx(null)
    save(periods.filter((_, i) => i !== idx))
  }

  return (
    <div className="bg-white rounded-xl border border-gray-200 shadow-sm p-4 sm:p-6">
      <div className="flex items-baseline justify-between gap-3 mb-1">
        <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide">
          Kedy sme preč
        </p>
        {stav && (
          <span className={`text-xs ${stav.startsWith('Chyba') ? 'text-red-600' : 'text-gray-400'}`}>
            {stav}
          </span>
        )}
      </div>
      <p className="text-sm text-gray-600 mb-4">
        Vybrané dni sa v diári podfarbia bledomodrou. Rezervácie sa dajú zadávať aj naďalej.
        Keď deň uplynie, políčko zošedne ako ostatné minulé dni.
      </p>

      {/* Pridanie obdobia */}
      <form onSubmit={handleAdd} className="flex flex-wrap items-end gap-3">
        <div className="flex-1 min-w-[140px]">
          <label className="block text-xs font-medium text-gray-700 mb-1">Od</label>
          <input type="date" value={from} onChange={e => changeFrom(e.target.value)}
                 className={inputCls} />
        </div>
        <div className="flex-1 min-w-[140px]">
          <label className="block text-xs font-medium text-gray-700 mb-1">Do</label>
          <input type="date" value={to} min={from || undefined}
                 onChange={e => { setTo(e.target.value); setFormErr('') }}
                 className={inputCls} />
        </div>
        <button type="submit" disabled={loading}
                className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-bold
                           transition-opacity hover:opacity-90 disabled:opacity-50"
                style={{ background: '#4cbfb3', color: '#0a2d2a' }}>
          <IconPlus size={16} stroke={2.5} />
          Pridať
        </button>
      </form>
      {formErr && (
        <p className="mt-2 text-sm text-red-600 bg-red-50 border border-red-200 px-3 py-2 rounded-lg">
          {formErr}
        </p>
      )}

      {/* Zoznam období */}
      <div className="mt-5">
        {loading ? (
          <div className="flex justify-center py-6">
            <div className="w-5 h-5 border-2 border-[#4cbfb3] border-t-transparent rounded-full animate-spin" />
          </div>
        ) : periods.length === 0 ? (
          <p className="text-sm text-gray-400">Žiadne obdobie nie je zadané.</p>
        ) : (
          <ul className="divide-y divide-gray-100 border border-gray-100 rounded-lg">
            {periods.map((p, idx) => {
              const over = p.to < todayISO
              return (
                <li key={`${p.from}_${p.to}`} className="flex items-center gap-3 px-3 py-2">
                  <span className={`w-3 h-3 rounded-sm shrink-0 ${over ? 'bg-gray-200' : 'bg-[#dbeafe] border border-[#b9d4f5]'}`} />
                  <div className="flex-1 min-w-0">
                    <p className={`text-sm font-medium ${over ? 'text-gray-400' : 'text-gray-900'}`}>
                      {p.from === p.to
                        ? formatDateSkYear(p.from)
                        : `${formatDateSkYear(p.from)} – ${formatDateSkYear(p.to)}`}
                    </p>
                    <p className="text-xs text-gray-400">
                      {daysLabel(dayCount(p.from, p.to))}{over && ' · už prebehlo'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDelete(idx)}
                    title="Vymazať obdobie"
                    aria-label="Vymazať obdobie"
                    className={`px-2 py-1.5 rounded-md text-xs font-bold border transition-colors
                                inline-flex items-center gap-1 shrink-0
                                ${confirmIdx === idx
                                  ? 'bg-red-600 border-red-600 text-white hover:bg-red-700'
                                  : 'border-gray-200 text-gray-400 hover:text-red-600 hover:border-red-300 hover:bg-red-50'}`}
                  >
                    <IconTrash size={14} />
                    {confirmIdx === idx && 'Naozaj?'}
                  </button>
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </div>
  )
}
