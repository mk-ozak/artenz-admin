// Koláčový graf obsadenosti plesu: obsadené miesta (tyrkysová) z plnej
// kapacity (zvyšok sivý). Počet obsadených je priamo v koláči, pod ním
// legenda a percentuálna obsadenosť. Nad kapacitou je koláč celý
// a percento červené.
const SOLD = '#4cbfb3'
const FREE = '#e3ebef'

const C = 100 // stred
const R = 92  // polomer

function point(frac, r = R) {
  // 0 = hore, v smere hodinových ručičiek
  const a = frac * 2 * Math.PI - Math.PI / 2
  return [C + r * Math.cos(a), C + r * Math.sin(a)]
}

function slice(from, to) {
  const [x0, y0] = point(from)
  const [x1, y1] = point(to)
  const large = to - from > 0.5 ? 1 : 0
  return `M ${C} ${C} L ${x0} ${y0} A ${R} ${R} 0 ${large} 1 ${x1} ${y1} Z`
}

export default function OccupancyPie({ sold, capacity }) {
  const frac = capacity > 0 ? sold / capacity : 0
  const shown = Math.min(Math.max(frac, 0), 1)
  const free = Math.max(capacity - sold, 0)
  const pct = Math.round(frac * 100)
  const over = sold > capacity

  // Číslo obsadených: v strede obsadeného výseku (pri plnom koláči v strede)
  const [lx, ly] = shown >= 1 ? [C, C] : point(shown / 2, R * 0.58)

  return (
    <div className="flex flex-col items-center">
      <svg viewBox="0 0 200 200" className="w-44 h-44" role="img"
           aria-label={`Obsadené ${sold} z ${capacity} miest`}>
        {shown <= 0 ? (
          <circle cx={C} cy={C} r={R} fill={FREE}><title>Voľné: {free}</title></circle>
        ) : shown >= 1 ? (
          <circle cx={C} cy={C} r={R} fill={SOLD}><title>Obsadené: {sold}</title></circle>
        ) : (
          <>
            <path d={slice(shown, 1)} fill={FREE} stroke="#fff" strokeWidth="2" strokeLinejoin="round">
              <title>Voľné: {free}</title>
            </path>
            <path d={slice(0, shown)} fill={SOLD} stroke="#fff" strokeWidth="2" strokeLinejoin="round">
              <title>Obsadené: {sold}</title>
            </path>
          </>
        )}
        {sold > 0 && (
          <text x={lx} y={ly} textAnchor="middle" dominantBaseline="central"
                fontSize={shown < 0.12 ? 18 : 26} fontWeight="700" fill="#0a2d2a"
                stroke="#fff" strokeWidth={shown < 0.12 ? 3 : 0} paintOrder="stroke">
            {sold}
          </text>
        )}
      </svg>

      <div className="flex items-center gap-4 mt-3 text-xs text-gray-600">
        <span className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-sm" style={{ background: SOLD }} />
          Obsadené <b className="text-gray-900">{sold}</b>
        </span>
        <span className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-sm border border-gray-300" style={{ background: FREE }} />
          Voľné <b className="text-gray-900">{free}</b>
        </span>
      </div>

      <p className={`mt-3 text-[32px] font-bold leading-none ${over ? 'text-red-600' : 'text-[#1a2830]'}`}>
        {pct} %
      </p>
      <p className="mt-1 text-xs text-[#8aaabb]">
        obsadenosť ({sold} z {capacity} miest)
      </p>
      {over && (
        <p className="mt-1 text-xs font-semibold text-red-600">
          Prekročená kapacita o {sold - capacity}
        </p>
      )}
    </div>
  )
}
