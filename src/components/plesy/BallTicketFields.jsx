import Segmented from '../Segmented'
import { BALLS, BALL_SOURCES } from '../../lib/plesy'

const INPUT =
  'w-full h-10 border border-gray-300 rounded-lg px-3 text-sm bg-white ' +
  'focus:outline-none focus:ring-2 focus:ring-[#4cbfb3] focus:border-transparent'

function Label({ children }) {
  return <label className="block text-xs font-medium text-gray-700 mb-1">{children}</label>
}

// Polia záznamu predaja lístkov — spoločné pre formulár na stránke
// aj okno úpravy. value = { ball_date, name, tickets, source, contact },
// onChange(patch).
export default function BallTicketFields({ value, onChange }) {
  // Zdroj mimo predvolieb (zadaný inak) sa pri úprave nestratí
  const sources = value.source && !BALL_SOURCES.includes(value.source)
    ? [...BALL_SOURCES, value.source]
    : BALL_SOURCES

  return (
    <div className="space-y-3">
      <div>
        <Label>Dátum plesu</Label>
        {/* Ples je vždy vybraný — klik na aktívny ho neodznačí */}
        <Segmented
          options={BALLS}
          value={value.ball_date}
          onChange={v => v && onChange({ ball_date: v })}
        />
      </div>

      {/* 1. riadok: meno + počet (menšie okienko) */}
      <div className="flex gap-2">
        <div className="flex-1 min-w-0">
          <Label>Meno</Label>
          <input
            type="text"
            value={value.name}
            onChange={e => onChange({ name: e.target.value })}
            className={INPUT}
          />
        </div>
        <div className="w-24 shrink-0">
          <Label>Počet lístkov</Label>
          <input
            type="number"
            inputMode="numeric"
            step="1"
            value={value.tickets}
            onChange={e => onChange({ tickets: e.target.value })}
            className={INPUT}
          />
        </div>
      </div>

      {/* 2. riadok: zdroj + telefón / e-mail */}
      <div className="grid grid-cols-2 gap-2">
        <div className="min-w-0">
          <Label>Zdroj</Label>
          <select
            value={value.source}
            onChange={e => onChange({ source: e.target.value })}
            className={INPUT}
          >
            <option value="" />
            {sources.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
        <div className="min-w-0">
          <Label>Telefón / e-mail</Label>
          <input
            type="text"
            value={value.contact}
            onChange={e => onChange({ contact: e.target.value })}
            className={INPUT}
          />
        </div>
      </div>
    </div>
  )
}
