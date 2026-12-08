import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { IconHome, IconPencil, IconTicket } from '@tabler/icons-react'
import { supabase } from '../lib/supabase'
import { useAuthStore } from '../store/auth'
import BottomNav from '../components/layout/BottomNav'
import BallTicketFields from '../components/plesy/BallTicketFields'
import BallTicketModal from '../components/plesy/BallTicketModal'
import OccupancyPie from '../components/plesy/OccupancyPie'
import {
  BALLS, BALL_CAPACITY, emptyTicketForm, formToTicket, isTicketFormEmpty, sumTickets,
} from '../lib/plesy'

// PLESY 2027 — evidencia predaja lístkov na plesy.
// Navrchu formulár (zapíše sa bez kontrol), pod ním zoznam vybraného plesu,
// koláč obsadenosti a percento. Úprava / zmazanie cez ceruzku (modál).
// Píše len admin; read_only vidí zoznamy a obsadenosť.
export default function Plesy() {
  const navigate = useNavigate()
  const role     = useAuthStore(s => s.role)
  const canEdit  = role === 'admin'

  const [rows,    setRows]    = useState([])
  const [loading, setLoading] = useState(true)
  const [error,   setError]   = useState(null)
  const [form,    setForm]    = useState(() => emptyTicketForm())
  const [adding,  setAdding]  = useState(false)
  const [ball,    setBall]    = useState(BALLS[0].value)
  const [editId,  setEditId]  = useState(null)

  useEffect(() => {
    supabase
      .from('ball_tickets')
      .select('*')
      .order('created_at', { ascending: false })
      .then(({ data, error }) => {
        if (error) {
          console.error('[Plesy] fetch error:', error.message)
          setError('Záznamy sa nepodarilo načítať.')
        }
        setRows(data ?? [])
        setLoading(false)
      })
  }, [])

  const sold = useMemo(() => {
    const s = {}
    for (const b of BALLS) s[b.value] = sumTickets(rows.filter(r => r.ball_date === b.value))
    return s
  }, [rows])

  const visible  = rows.filter(r => r.ball_date === ball)
  const ballInfo = BALLS.find(b => b.value === ball)
  const editRow  = rows.find(r => r.id === editId) ?? null

  async function handleAdd(e) {
    e.preventDefault()
    if (adding || isTicketFormEmpty(form)) return
    setAdding(true)
    setError(null)
    const { data, error } = await supabase
      .from('ball_tickets')
      .insert(formToTicket(form))
      .select()
      .single()
    setAdding(false)
    if (error) {
      console.error('[Plesy] insert error:', error.message)
      setError('Záznam sa nepodarilo uložiť.')
      return
    }
    setRows(rs => [data, ...rs])
    // Zoznam sa prepne na ples, na ktorý sa práve predávalo; ples vo
    // formulári ostáva (ďalší predaj býva na ten istý)
    setBall(data.ball_date)
    setForm(emptyTicketForm(form.ball_date))
  }

  async function handleSave(id, f) {
    setError(null)
    const { data, error } = await supabase
      .from('ball_tickets')
      .update(formToTicket(f))
      .eq('id', id)
      .select()
      .single()
    if (error) {
      console.error('[Plesy] update error:', error.message)
      setError('Zmenu sa nepodarilo uložiť.')
      return false
    }
    setRows(rs => rs.map(r => (r.id === id ? data : r)))
    return true
  }

  async function handleDelete(id) {
    setError(null)
    const { error } = await supabase.from('ball_tickets').delete().eq('id', id)
    if (error) {
      console.error('[Plesy] delete error:', error.message)
      setError('Záznam sa nepodarilo zmazať.')
      return false
    }
    setRows(rs => rs.filter(r => r.id !== id))
    return true
  }

  const formEmpty = isTicketFormEmpty(form)

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      {/* Hlavička — rovnaký vzor ako Dopyty */}
      <header className="px-4 py-3 flex items-center gap-3" style={{ background: '#354d5d' }}>
        <button
          onClick={() => navigate('/')}
          aria-label="Domov"
          className="w-10 h-10 xl:w-8 xl:h-8 rounded flex items-center justify-center
                     transition-opacity opacity-60 hover:opacity-100"
          style={{ color: '#ddeef6' }}
        >
          <IconHome className="w-7 h-7 xl:w-5 xl:h-5" stroke={2} />
        </button>
        <div>
          <p className="text-[10px] tracking-[.16em] uppercase" style={{ color: 'rgba(255,255,255,.4)' }}>
            ARTENZ
          </p>
          <p className="text-[18px] font-bold leading-tight" style={{ color: '#ddeef6' }}>PLESY 2027</p>
        </div>
      </header>

      <main className="w-full max-w-3xl mx-auto px-3 sm:px-4 py-4 flex-1 space-y-4">
        {/* 1. Formulár — zapíše sa bez kontrol */}
        {canEdit && (
          <form
            onSubmit={handleAdd}
            className="rounded-card bg-white border border-[#e0e8ec] p-4 space-y-4"
          >
            <p className="text-[11px] font-bold tracking-[.12em] uppercase text-[#8aaabb]">
              Predaj lístkov
            </p>
            <BallTicketFields
              value={form}
              onChange={patch => setForm(f => ({ ...f, ...patch }))}
            />
            <button
              type="submit"
              disabled={adding || formEmpty}
              className="w-full px-4 py-2.5 text-sm font-bold rounded-lg transition-opacity
                         hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed"
              style={{ background: '#4cbfb3', color: '#0a2d2a' }}
            >
              {adding ? 'Ukladám…' : 'Pridať'}
            </button>
          </form>
        )}

        {error && (
          <p className="text-sm text-red-600 bg-red-50 border border-red-200 px-3 py-2 rounded-lg">
            {error}
          </p>
        )}

        {/* 2. Výber plesu — filter zoznamu */}
        <div className="flex gap-1.5">
          {BALLS.map(b => {
            const active = ball === b.value
            return (
              <button
                key={b.value}
                type="button"
                onClick={() => setBall(b.value)}
                className={`flex-1 px-3 py-2 rounded-full text-sm font-semibold transition-colors
                            border ${active
                              ? 'border-transparent bg-[#4cbfb3] text-[#0a2d2a]'
                              : 'border-[#e0e8ec] bg-white text-gray-600 hover:bg-gray-50'}`}
              >
                Ples {b.label}
                <span className={active ? 'ml-1.5 opacity-70' : 'ml-1.5 text-gray-400'}>
                  {sold[b.value]}
                </span>
              </button>
            )
          })}
        </div>

        {/* 3. Zoznam vybraného plesu */}
        {loading ? (
          <p className="text-sm text-[#8aaabb] px-1 py-6">Načítavam…</p>
        ) : visible.length === 0 ? (
          <div className="rounded-card bg-white border border-[#e0e8ec] px-4 py-10 text-center">
            <IconTicket size={28} className="mx-auto mb-2 text-[#c3d3dc]" />
            <p className="text-sm text-[#8aaabb]">Na tento ples zatiaľ nie je zapísaný žiadny predaj.</p>
          </div>
        ) : (
          <div className="rounded-card bg-white border border-[#e0e8ec] overflow-hidden">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[11px] uppercase tracking-wider text-[#8aaabb] bg-[#f7fafb]">
                  <th className="px-4 py-2 font-semibold">Meno</th>
                  <th className="px-2 py-2 font-semibold text-right">Lístky</th>
                  <th className="px-3 py-2 font-semibold hidden sm:table-cell">Zdroj</th>
                  <th className="px-3 py-2 font-semibold hidden sm:table-cell">Telefón / e-mail</th>
                  {canEdit && <th className="w-12" />}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#eef2f5]">
                {visible.map(r => (
                  <tr key={r.id} className="align-top">
                    <td className="px-4 py-2.5 min-w-0">
                      <p className={`font-semibold break-words ${r.name ? 'text-[#1a2830]' : 'text-gray-300'}`}>
                        {r.name ?? '—'}
                      </p>
                      {/* Mobil: zdroj a kontakt pod menom */}
                      {(r.source || r.contact) && (
                        <p className="sm:hidden text-xs text-[#8aaabb] break-words">
                          {[r.source, r.contact].filter(Boolean).join(' · ')}
                        </p>
                      )}
                    </td>
                    <td className="px-2 py-2.5 text-right font-bold text-[#1a2830] whitespace-nowrap">
                      {r.tickets ?? <span className="text-gray-300 font-normal">—</span>}
                    </td>
                    <td className="px-3 py-2.5 text-gray-600 hidden sm:table-cell break-words">
                      {r.source ?? ''}
                    </td>
                    <td className="px-3 py-2.5 text-gray-600 hidden sm:table-cell break-all">
                      {r.contact ?? ''}
                    </td>
                    {canEdit && (
                      <td className="pr-2 py-1.5 text-right">
                        <button
                          type="button"
                          onClick={() => setEditId(r.id)}
                          title="Upraviť"
                          aria-label="Upraviť"
                          className="p-2 rounded-lg text-[#8aaabb] hover:text-[#354d5d] hover:bg-gray-100
                                     transition-colors"
                        >
                          <IconPencil size={18} />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="bg-[#f7fafb] border-t border-[#e0e8ec]">
                  <td className="px-4 py-2 text-xs font-medium text-gray-500">Spolu</td>
                  <td className="px-2 py-2 text-right font-bold text-[#1a2830]">{sold[ball]}</td>
                  <td className="hidden sm:table-cell" />
                  <td className="hidden sm:table-cell" />
                  {canEdit && <td />}
                </tr>
              </tfoot>
            </table>
          </div>
        )}

        {/* 4. Obsadenosť vybraného plesu */}
        {!loading && (
          <div className="rounded-card bg-white border border-[#e0e8ec] px-4 py-5">
            <p className="text-[11px] font-bold tracking-[.12em] uppercase text-[#8aaabb] text-center mb-3">
              Obsadenosť — ples {ballInfo.label}
            </p>
            <OccupancyPie sold={sold[ball]} capacity={BALL_CAPACITY} />
          </div>
        )}
      </main>

      <div className="xl:hidden">
        <BottomNav />
      </div>

      {editRow && (
        <BallTicketModal
          row={editRow}
          onSave={f => handleSave(editRow.id, f)}
          onDelete={() => handleDelete(editRow.id)}
          onClose={() => setEditId(null)}
        />
      )}
    </div>
  )
}
