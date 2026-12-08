import { useState } from 'react'
import { IconTrash } from '@tabler/icons-react'
import BallTicketFields from './BallTicketFields'
import { ticketToForm } from '../../lib/plesy'

// Úprava záznamu predaja lístkov: zmena polí alebo zmazanie (2 kliky).
// onSave(form) a onDelete() rieši stránka; vracajú true pri úspechu.
export default function BallTicketModal({ row, onSave, onDelete, onClose }) {
  const [form, setForm] = useState(() => ticketToForm(row))
  const [busy, setBusy] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  async function handleSave() {
    setBusy(true)
    const ok = await onSave(form)
    setBusy(false)
    if (ok) onClose()
  }

  async function handleDelete() {
    if (!confirmDelete) {
      setConfirmDelete(true)
      return
    }
    setBusy(true)
    const ok = await onDelete()
    setBusy(false)
    if (ok) onClose()
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 px-4">
      <div className="bg-white rounded-xl shadow-2xl w-full max-w-sm overflow-hidden">
        <div className="px-5 py-4" style={{ background: '#354d5d' }}>
          <h2 className="font-semibold text-sm" style={{ color: '#ddeef6' }}>Upraviť záznam</h2>
        </div>

        <div className="p-5 space-y-4">
          <BallTicketFields
            value={form}
            onChange={patch => setForm(f => ({ ...f, ...patch }))}
          />

          <div className="flex gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              className="flex-1 px-3 py-2.5 border border-gray-300 text-gray-700 text-sm
                         font-medium rounded-lg hover:bg-gray-50 transition-colors disabled:opacity-50"
            >
              Zrušiť
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={busy}
              className="flex-1 px-3 py-2.5 text-sm font-bold rounded-lg transition-opacity
                         hover:opacity-90 disabled:opacity-50"
              style={{ background: '#4cbfb3', color: '#0a2d2a' }}
            >
              Uložiť
            </button>
          </div>

          {/* Zmazanie — naozaj maže riadok, nedá sa vrátiť */}
          <button
            type="button"
            onClick={handleDelete}
            disabled={busy}
            className={`w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg
                        text-sm font-medium transition-colors border disabled:opacity-50
                        ${confirmDelete
                          ? 'border-red-600 bg-red-600 text-white'
                          : 'border-red-300 text-red-600 hover:bg-red-50'}`}
          >
            <IconTrash size={16} />
            {confirmDelete ? 'Naozaj zmazať? Klikni znova' : 'Zmazať záznam'}
          </button>
        </div>
      </div>
    </div>
  )
}
