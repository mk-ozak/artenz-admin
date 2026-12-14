import { useState } from 'react'
import DiaryEventBlock from './DiaryEventBlock'
import { bookingTitle, voStatusOf } from '../../lib/vo'
import { toISO } from '../../utils/diaryWeeks'
import { isAwayDay } from '../../lib/awayPeriods'
import { pressToAdd } from '../../utils/longPress'

const HALLS = ['ARTENZ_PLUS', 'ARTENZ', 'LUNA', 'CATERING']

// Priehľadná šedá vrstva (cca 10 %) pre dni staršie ako dnešok – štruktúra diára
// (mriežka, rezervácie) ostáva viditeľná. Zákaz pridávania, klik na rezervácie ostáva.
const PAST_BG = 'rgba(99, 116, 133, 0.10)'

// Bledomodré pozadie dní „sme preč" (Nastavenia → Diár). Len dnešok a budúcnosť —
// minulý deň má prednosť a ostane šedý. Na pridávanie rezervácií nemá vplyv.
const AWAY_BG = '#dbeafe'

// V zatmavenej (minulej) aj bledomodrej („sme preč") časti sú čiary mriežky biele.
const whiteBorder = (on) => on ? { borderColor: '#ffffff' } : {}

// Deň je podfarbený (šedý minulý alebo bledomodrý „sme preč") — pre biele okraje celej bunky po–štv
function isMarked(date, todayISO, isAway, year, month) {
  return toISO(date) < todayISO || (!isOutside(date, year, month) && isAway(date))
}

function getEvent(bookings, date, hall) {
  const iso = toISO(date)
  return bookings.find(b => b.date === iso && b.hall === hall) ?? null
}

function getEvents(bookings, date, hall) {
  const iso = toISO(date)
  return bookings.filter(b => b.date === iso && b.hall === hall)
}

// Rezervácia zošedne až po vyúčtovaní (doklad vyplnený), nie kvôli dátumu.
const settled = (b) => !!b?.settlement_document

function isOutside(date, year, month) {
  return date.getMonth() !== month || date.getFullYear() !== year
}

// Unified CATERING cell content — works for all row types
function CateringContent({ evts, size, past, onBookingClick, onAddClick, className = '' }) {
  const [expanded, setExpanded] = useState(false)
  const [first, ...rest] = evts

  if (!first) {
    // Bez rezervácie: minulý deň → nepridáva sa (žiadny hover/klik)
    return past
      ? <div className={`w-full h-full min-h-[28px] ${className}`} />
      : (
        <button type="button" {...pressToAdd(onAddClick)}
                className={`w-full h-full min-h-[28px] hover:bg-indigo-50/60 transition-colors rounded ${className}`} />
      )
  }

  return (
    <div className={`flex flex-col gap-px h-full ${className}`} style={{ padding: '2px' }}>
      <DiaryEventBlock title={bookingTitle(first)} hall="CATERING"
                       status={first.status ?? 'dopyt'} size={size} past={settled(first)} vo={voStatusOf(first)}
                       onClick={() => onBookingClick(first)} />
      {rest.length > 0 && (
        <>
          <button
            onClick={e => { e.stopPropagation(); setExpanded(v => !v) }}
            className="px-1 py-px bg-[#dde6ea] rounded text-[9px] text-[#4a6878]
                       cursor-pointer hover:bg-[#cdd8de] leading-tight text-left shrink-0">
            {expanded ? '▲ skryť' : `+${rest.length} ďalšia ▾`}
          </button>
          {expanded && rest.map((e, i) => (
            <DiaryEventBlock key={i} title={bookingTitle(e)} hall="CATERING"
                             status={e.status ?? 'dopyt'} size={size} past={settled(e)} vo={voStatusOf(e)}
                             onClick={() => onBookingClick(e)} />
          ))}
        </>
      )}
      {/* Remaining space is clickable to add another booking (iba pre dnešok a budúcnosť) */}
      {past
        ? <div className="flex-1 min-h-[6px]" />
        : (
          <div className="flex-1 min-h-[6px] cursor-pointer hover:bg-indigo-50/60 transition-colors rounded"
               {...pressToAdd(onAddClick)} />
        )}
    </div>
  )
}

function DateCell({ date, year, month, type, past, away }) {
  const outside  = isOutside(date, year, month)
  const isSun    = type === 'sun'
  const dayNames = { sun: 'ned', fri: 'pia', sat: 'sob' }
  return (
    <td className="border-r border-b border-[#e0e8ec] border-b-[#e8eef2] px-1 py-1 align-top w-14"
        style={{ background: past ? PAST_BG : away ? AWAY_BG : '#f8fafb', ...whiteBorder(past || away) }}>
      {!outside && (
        <>
          <span className={`text-[13px] font-bold block leading-tight
                            ${isSun ? 'text-[#c84040]' : 'text-[#354d5d]'}`}>
            {date.getDate()}
          </span>
          <span className={`text-[10px] block ${isSun ? 'text-[#c84040]' : 'text-[#8aaabb]'}`}>
            {dayNames[type]}
          </span>
        </>
      )}
    </td>
  )
}

function WeekdayDateCell({ mon, tue, wed, thu, year, month, todayISO, isAway }) {
  const cells = [
    { date: mon, label: 'po' },
    { date: wed, label: 'st' },
    { date: tue, label: 'ut' },
    { date: thu, label: 'štv' },
  ]
  const allMarked = cells.every(c => isMarked(c.date, todayISO, isAway, year, month))
  return (
    <td className="border-r border-b border-[#e0e8ec] border-b-[#e8eef2] w-14 bg-[#f8fafb]"
        style={{ padding: 0, ...whiteBorder(allMarked) }}>
      <div className="grid grid-cols-2 h-full">
        {cells.map((c, i) => {
          const outside = isOutside(c.date, year, month)
          const past    = toISO(c.date) < todayISO
          const away    = !outside && isAway(c.date)
          return (
            <div key={i}
                 style={{ background: past ? PAST_BG : away ? AWAY_BG : undefined, ...whiteBorder(past || away) }}
                 className={[
                   'flex flex-col items-center justify-center py-0.5',
                   i < 2 ? 'border-b border-dashed border-[#dde8ee]' : '',
                   i % 2 === 0 ? 'border-r border-dashed border-[#dde8ee]' : '',
                 ].join(' ')}>
              {!outside && (
                <>
                  <span className="text-[10px] font-bold text-[#354d5d] leading-none">
                    {c.date.getDate()}
                  </span>
                  <span className="text-[8px] text-[#8aaabb]">{c.label}</span>
                </>
              )}
            </div>
          )
        })}
      </div>
    </td>
  )
}

function WeekdayHallCell({ mon, tue, wed, thu, year, month, todayISO, isAway, hall, bookings, onBookingClick, onEmptyClick }) {
  const days = [mon, wed, tue, thu]
  const allMarked = days.every(d => isMarked(d, todayISO, isAway, year, month))
  return (
    <td className="hc border-r last:border-r-0 border-b border-[#e8eef2]"
        style={{ padding: 0, ...whiteBorder(allMarked) }}>
      <div className="grid grid-cols-2 h-full">
        {days.map((date, idx) => {
          const outside = isOutside(date, year, month)
          const past    = toISO(date) < todayISO
          const away    = !outside && !past && isAway(date)
          const evt     = !outside ? getEvent(bookings, date, hall) : null
          const canAdd  = !outside && !evt && !past
          return (
            <div key={idx}
                 style={{ background: past ? PAST_BG : undefined, ...whiteBorder(past || away) }}
                 className={[
                   'p-0.5 overflow-hidden min-h-[30px]',
                   // Modré pozadie triedou (nie inline štýlom), aby ho prebilo hover zvýraznenie
                   away ? 'bg-[#dbeafe]' : '',
                   idx < 2 ? 'border-b border-dashed border-[#e8eef2]' : '',
                   idx % 2 === 0 ? 'border-r border-dashed border-[#e8eef2]' : '',
                   canAdd ? 'cursor-pointer hover:bg-indigo-50/60 transition-colors' : '',
                 ].join(' ')}
                 {...(canAdd ? pressToAdd(() => onEmptyClick(date, hall)) : {})}
            >
              {evt && (
                <DiaryEventBlock title={bookingTitle(evt)} hall={hall}
                                 status={evt.status ?? 'dopyt'} size="sm" past={settled(evt)} vo={voStatusOf(evt)}
                                 onClick={() => onBookingClick(evt)} />
              )}
            </div>
          )
        })}
      </div>
    </td>
  )
}

function WeekdayCateringCell({ mon, tue, wed, thu, year, month, todayISO, isAway, bookings, onBookingClick, onEmptyClick }) {
  const days = [mon, wed, tue, thu]
  const allMarked = days.every(d => isMarked(d, todayISO, isAway, year, month))
  return (
    <td className="hc border-r-0 border-b border-[#e8eef2]"
        style={{ padding: 0, ...whiteBorder(allMarked) }}>
      <div className="grid grid-cols-2 h-full">
        {days.map((date, idx) => {
          const outside = isOutside(date, year, month)
          const past    = toISO(date) < todayISO
          const away    = !outside && isAway(date)
          const evts    = !outside ? getEvents(bookings, date, 'CATERING') : []
          const borderClasses = [
            idx < 2 ? 'border-b border-dashed border-[#e8eef2]' : '',
            idx % 2 === 0 ? 'border-r border-dashed border-[#e8eef2]' : '',
          ].join(' ')
          return (
            <div key={idx}
                 style={{ background: past ? PAST_BG : away ? AWAY_BG : undefined, ...whiteBorder(past || away) }}
                 className={`overflow-hidden min-h-[30px] ${borderClasses}`}>
              {!outside && (
                <CateringContent evts={evts} size="sm" past={past}
                                 onBookingClick={onBookingClick}
                                 onAddClick={() => onEmptyClick(date, 'CATERING')} />
              )}
            </div>
          )
        })}
      </div>
    </td>
  )
}

export default function DiaryWeekRows({ week, year, month, todayISO, bookings, awayPeriods = [], onCellClick, onBookingClick }) {
  const { sun, mon, tue, wed, thu, fri, sat } = week

  const isPast = (date) => toISO(date) < todayISO
  const isAway = (date) => isAwayDay(awayPeriods, toISO(date))
  // Pozadie bunky sály: minulý deň šedý (aj keď sme boli preč), inak bledomodrý, ak sme preč
  const cellBg = (date) =>
    isPast(date) ? { background: PAST_BG, borderColor: '#ffffff' }
    : isAway(date) ? { background: AWAY_BG, borderColor: '#ffffff' }
    : {}

  function handleEmpty(date, hall) {
    if (isOutside(date, year, month) || isPast(date)) return
    onCellClick?.(toISO(date), hall)
  }

  // Renders a single hall cell for Sun/Fri rows (handles outside days)
  function renderHallCell(date, hall, size, minH) {
    const outside = isOutside(date, year, month)
    const past    = isPast(date)
    const bg      = cellBg(date)

    if (outside) {
      return (
        <td key={hall} className="hc border-r last:border-r-0 border-b border-[#e8eef2]"
            style={past ? bg : undefined} />
      )
    }

    if (hall !== 'CATERING') {
      const evt = getEvent(bookings, date, hall)
      return (
        <td key={hall} className="hc border-r last:border-r-0 border-b border-[#e8eef2]"
            style={{ padding: '3px', ...bg }}>
          {evt ? (
            <DiaryEventBlock title={bookingTitle(evt)} hall={hall}
                             status={evt.status ?? 'dopyt'} size={size} past={settled(evt)} vo={voStatusOf(evt)}
                             onClick={() => onBookingClick(evt)} />
          ) : past ? (
            <div className={`w-full h-full ${minH}`} />
          ) : (
            <button type="button" {...pressToAdd(() => handleEmpty(date, hall))}
                    className={`w-full h-full hover:bg-indigo-50/60 transition-colors rounded ${minH}`} />
          )}
        </td>
      )
    }

    // CATERING — supports multiple bookings
    const evts = getEvents(bookings, date, 'CATERING')
    return (
      <td key={hall} className="hc border-r last:border-r-0 border-b border-[#e8eef2]"
          style={{ padding: 0, ...bg }}>
        <CateringContent evts={evts} size={size} past={past}
                         onBookingClick={onBookingClick}
                         onAddClick={() => handleEmpty(date, 'CATERING')} />
      </td>
    )
  }

  // Renders a single hall cell for Sat row (handles outside days)
  function renderSatHallCell(hall) {
    const outside = isOutside(sat, year, month)
    const past    = isPast(sat)
    const bg      = cellBg(sat)

    if (outside) {
      return (
        <td key={hall} className="hc border-r last:border-r-0 border-b border-[#e8eef2]"
            style={past ? bg : undefined} />
      )
    }

    const evt = getEvent(bookings, sat, hall)

    if (!evt) {
      return (
        <td key={hall} className="hc border-r last:border-r-0 border-b border-[#e8eef2]" style={{ padding: 0, ...bg }}>
          {past
            ? <div className="w-full h-full min-h-[76px]" />
            : (
              <button type="button" {...pressToAdd(() => handleEmpty(sat, hall))}
                      className="w-full h-full min-h-[76px] hover:bg-indigo-50/60 transition-colors rounded" />
            )}
        </td>
      )
    }
    return (
      <td key={hall} className="hc border-r last:border-r-0 border-b border-[#e8eef2]"
          style={{ padding: 0, ...bg }}>
        <div className="sat-inner">
          <div className="evl">
            <DiaryEventBlock title={bookingTitle(evt)} hall={hall}
                             status={evt.status ?? 'dopyt'} size="lg" past={settled(evt)} vo={voStatusOf(evt)}
                             onClick={() => onBookingClick(evt)} />
          </div>
        </div>
      </td>
    )
  }

  const sunOut  = isOutside(sun, year, month)
  const wdayOut = [mon, tue, wed, thu].every(d => isOutside(d, year, month))
  const friOut  = isOutside(fri, year, month)
  const satOut  = isOutside(sat, year, month)

  const satPast = isPast(sat)

  return (
    <>
      {/* Sunday */}
      {!sunOut && (
        <tr className="sun-row">
          <DateCell date={sun} year={year} month={month} type="sun" past={isPast(sun)} away={isAway(sun)} />
          {HALLS.map(h => renderHallCell(sun, h, 'sm', 'min-h-[28px]'))}
        </tr>
      )}

      {/* Mon–Thu 2×2 */}
      {!wdayOut && (
        <tr className="wday-row">
          <WeekdayDateCell mon={mon} tue={tue} wed={wed} thu={thu} year={year} month={month} todayISO={todayISO} isAway={isAway} />
          {['ARTENZ_PLUS', 'ARTENZ', 'LUNA'].map(h => (
            <WeekdayHallCell key={h} mon={mon} tue={tue} wed={wed} thu={thu}
                             year={year} month={month} todayISO={todayISO} isAway={isAway}
                             hall={h} bookings={bookings} onBookingClick={onBookingClick}
                             onEmptyClick={handleEmpty} />
          ))}
          <WeekdayCateringCell mon={mon} tue={tue} wed={wed} thu={thu}
                               year={year} month={month} todayISO={todayISO} isAway={isAway}
                               bookings={bookings} onBookingClick={onBookingClick}
                               onEmptyClick={handleEmpty} />
        </tr>
      )}

      {/* Friday */}
      {!friOut && (
        <tr className="fri-row">
          <DateCell date={fri} year={year} month={month} type="fri" past={isPast(fri)} away={isAway(fri)} />
          {HALLS.map(h => renderHallCell(fri, h, 'md', 'min-h-[38px]'))}
        </tr>
      )}

      {/* Saturday */}
      {!satOut && (
        <tr className="sat-row">
          <DateCell date={sat} year={year} month={month} type="sat" past={satPast} away={isAway(sat)} />
          {['ARTENZ_PLUS', 'ARTENZ', 'LUNA'].map(h => renderSatHallCell(h))}
          <td className="hc border-b border-[#e8eef2] last:border-r-0"
              style={{ padding: 0, ...cellBg(sat) }}>
            <div className="sat-inner">
              <CateringContent evts={getEvents(bookings, sat, 'CATERING')} size="lg"
                               className="cat-exp" past={satPast}
                               onBookingClick={onBookingClick}
                               onAddClick={() => handleEmpty(sat, 'CATERING')} />
            </div>
          </td>
        </tr>
      )}
    </>
  )
}
