import { useNavigate } from 'react-router-dom'
import { IconCalendar, IconMail, IconChartBar, IconSettings } from '@tabler/icons-react'
import { useNewInquiriesCount } from '../../hooks/useNewInquiriesCount'
import NavButton from './NavButton'

// 1 nový dopyt / 2–4 nové dopyty / 5+ nových dopytov
function dopytyPlural(n) {
  if (n === 1) return '1 nový dopyt'
  if (n >= 2 && n <= 4) return `${n} nové dopyty`
  return `${n} nových dopytov`
}

// 1 akcia / 2–4 akcie / 5+ akcií
function akciePlural(n) {
  if (n === 1) return '1 akcia'
  if (n >= 2 && n <= 4) return `${n} akcie`
  return `${n} akcií`
}

export default function NavGrid({ stats }) {
  const navigate = useNavigate()
  // Všetky akcie mesiaca — všetky sály aj catering (vrátane VO), každý stav; bez zmazaných
  const total    = stats ? stats.ap + stats.a + stats.luna + stats.cat : 0
  // Ešte nezrealizované (od dnes do konca mesiaca): ostáva 1 / ostávajú 2–4 / ostáva 5+
  const left     = stats?.remaining ?? 0
  const leftText = left >= 2 && left <= 4 ? `ostávajú ${left}` : `ostáva ${left}`
  const newCount = useNewInquiriesCount()

  return (
    <div className="grid grid-cols-2 xl:grid-cols-4 gap-2.5 px-4 py-3.5">
      <NavButton
        icon={<IconCalendar size={28} />}
        label="Diár"
        sub={total
          ? <>{akciePlural(total)} tento mesiac<br />{leftText}</>
          : 'Mesačný prehľad'}
        bgColor="#3db8ad"
        onClick={() => navigate('/diary')}
      />
      <NavButton
        icon={<IconMail size={28} />}
        label="Dopyty"
        sub={newCount ? dopytyPlural(newCount) : 'Z webu'}
        bgColor="#5b9bd1"
        badge={newCount}
        onClick={() => navigate('/dopyty')}
      />
      <NavButton
        icon={<IconChartBar size={28} />}
        label="Financie"
        sub="Očakávaná tržba"
        bgColor="#d4a036"
        onClick={() => navigate('/finance')}
      />
      <NavButton
        icon={<IconSettings size={28} />}
        label="Nastavenia"
        sub="Profil a sály"
        bgColor="#f0f4f7"
        textDark
        onClick={() => navigate('/settings')}
      />
    </div>
  )
}
