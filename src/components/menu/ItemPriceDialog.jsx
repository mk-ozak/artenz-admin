import { useState } from 'react'
import { parseAmount } from '../../lib/ingredients'

// Text poľa → cena (čiarka aj bodka), prázdne/neplatné/záporné → null
export const parsePrice = v => {
  const n = parseAmount(String(v ?? '').replace('−', '-'))
  return n != null && n >= 0 ? Math.round(n * 100) / 100 : null
}

// Okno s povinnou cenou pri vytváraní novej položky studenej kuchyne
// (Nastavenia → Menu aj výber v menu akcie). Položka vznikne až po zadaní
// ceny — onConfirm(cena); Zrušiť = položka sa nevytvorí. Cena sa ťahá do
// Vyúčtovania akcií (menu_items.price).
//   name — názov novej položky, unit — jednotka kategórie (ks, kg…)
export default function ItemPriceDialog({ name, unit, busy = false, onConfirm, onCancel }) {
  const [text, setText] = useState('')
  const price = parsePrice(text)
  const canSave = text.trim() !== '' && price != null && !busy

  function submit(e) {
    e.preventDefault()
    if (canSave) onConfirm(price)
  }

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 px-4"
      onClick={e => { if (e.target === e.currentTarget && !busy) onCancel() }}
    >
      <form onSubmit={submit} className="bg-white rounded-xl shadow-2xl w-full max-w-sm overflow-hidden">
        <div className="px-5 py-4" style={{ background: '#354d5d' }}>
          <h2 className="font-semibold text-sm" style={{ color: '#ddeef6' }}>Cena položky</h2>
        </div>

        <div className="p-5 space-y-4">
          <p className="text-sm text-gray-700">
            Studená kuchyňa — <span className="font-semibold">{name}</span>
          </p>

          <div>
            <label className="block text-xs font-medium text-gray-700 mb-1">
              Cena za {unit || 'ks'} (€)
            </label>
            <input
              autoFocus
              type="text"
              inputMode="decimal"
              value={text}
              onChange={e => setText(e.target.value)}
              placeholder="napr. 1,20"
              className={`w-full border rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2
                          focus:ring-[#4cbfb3]
                          ${text.trim() !== '' && price == null ? 'border-[#e5484d] bg-[#fdecec]' : 'border-gray-300'}`}
            />
            <p className="mt-1 text-[11px] text-gray-400">
              Cena sa ťahá do Vyúčtovania akcií. Zmeniť ju môžeš v Nastaveniach → Menu.
            </p>
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={onCancel}
              disabled={busy}
              className="flex-1 px-3 py-2.5 border border-gray-300 text-gray-700 text-sm font-medium
                         rounded-lg hover:bg-gray-50 transition-colors disabled:opacity-50"
            >
              Zrušiť
            </button>
            <button
              type="submit"
              disabled={!canSave}
              className="flex-1 px-3 py-2.5 text-sm font-bold rounded-lg transition-opacity
                         hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed"
              style={{ background: '#4cbfb3', color: '#0a2d2a' }}
            >
              {busy ? 'Ukladám…' : 'Vytvoriť položku'}
            </button>
          </div>
        </div>
      </form>
    </div>
  )
}
