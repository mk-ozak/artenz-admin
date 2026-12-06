import { IconChevronDown } from '@tabler/icons-react'

// Lišta zbaľovacieho bloku detailu rezervácie — vzhľad ako hlavička MENU.
// Klik kamkoľvek na lištu zbalí/rozbalí blok (okrem tlačidiel v `actions`).
//   summary      — krátke zhrnutie vpravo (aj pri zbalenom bloku)
//   summaryAlert — zhrnutie načerveno (napr. chýba cena, nedokončená položka)
//   actions      — tlačidlá vpravo (napr. akcie menu), zobrazia sa len pri otvorenom bloku
export function SectionBar({ title, summary, summaryAlert = false, open, onToggle, actions }) {
  return (
    <div
      onClick={onToggle}
      className="px-4 py-1 min-h-[40px] flex items-center gap-2 rounded-card cursor-pointer select-none"
      style={{ background: '#354d5d' }}
    >
      {/* Tlačidlo len pre klávesnicu/čítačky — klik spracuje lišta */}
      <button
        type="button"
        aria-expanded={open}
        className="shrink-0 text-left text-[12px] font-bold tracking-[.16em] uppercase focus:outline-none
                   focus-visible:underline"
        style={{ color: '#ddeef6' }}
      >
        {title}
      </button>
      <span
        className="flex-1 min-w-0 truncate text-right text-[12px] font-medium"
        style={{ color: summaryAlert ? '#ff9d9d' : '#a9c2cf' }}
      >
        {summary}
      </span>
      {open && actions && (
        <span className="flex items-center gap-1 shrink-0" onClick={e => e.stopPropagation()}>
          {actions}
        </span>
      )}
      <IconChevronDown
        size={16}
        className={`shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
        style={{ color: '#ddeef6' }}
      />
    </div>
  )
}

// Zbaľovací blok: lišta + obsah. Zbalený obsah je len skrytý (ostáva
// pripojený) — napr. menu dodáva dáta pre Vyúčtovanie aj Prehľady aj zbalené.
export default function DetailSection({ title, summary, summaryAlert, open, onToggle, actions, children }) {
  return (
    <section>
      <SectionBar
        title={title}
        summary={summary}
        summaryAlert={summaryAlert}
        open={open}
        onToggle={onToggle}
        actions={actions}
      />
      <div className={open ? 'mt-3 space-y-3' : 'hidden'}>
        {children}
      </div>
    </section>
  )
}
