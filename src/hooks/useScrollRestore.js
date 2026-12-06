import { useEffect, useLayoutEffect, useRef } from 'react'
import { useNavigationType } from 'react-router-dom'

// Návrat „Späť" (napr. z detailu rezervácie) na rovnaké miesto stránky.
// Pozícia scrollu sa priebežne ukladá do sessionStorage; pri návrate cez
// históriu (POP — Späť, aj obnovenie stránky) sa po načítaní obsahu obnoví.
// Nová návšteva (odkaz, menu) začína hore.
//   key   — kľúč v sessionStorage
//   ready — obsah je načítaný (výška stránky už sedí)
//   ref   — scrollovací prvok (bez neho okno)
export function useScrollRestore(key, ready, ref) {
  const navType  = useNavigationType()
  const restored = useRef(false)

  const setY = y => {
    const el = ref?.current
    if (el) el.scrollTop = y
    else window.scrollTo(0, y)
  }

  // Nová návšteva → hore (okno si inak drží pozíciu z predošlej stránky)
  useLayoutEffect(() => {
    restored.current = false
    if (navType !== 'POP') setY(0)
  }, [key]) // eslint-disable-line react-hooks/exhaustive-deps

  // Priebežné ukladanie
  useEffect(() => {
    const el = ref?.current
    const target = el ?? window
    let alive = true
    let frame = 0
    const save = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        if (alive) sessionStorage.setItem(key, String(el ? el.scrollTop : window.scrollY))
      })
    }
    target.addEventListener('scroll', save, { passive: true })
    return () => {
      alive = false
      cancelAnimationFrame(frame)
      target.removeEventListener('scroll', save)
    }
  }, [key, ref])

  // Obnova po načítaní — len pri návrate. Kým sa obsah dokresľuje (bloky
  // dashboardu, menu), stránka môže byť ešte nižšia → skúša sa ~1 s, kým
  // pozícia nesedí; dotyk/koliesko používateľa skúšanie zastaví.
  useEffect(() => {
    if (!ready || restored.current) return
    restored.current = true
    if (navType !== 'POP') return
    const y = Number(sessionStorage.getItem(key)) || 0
    if (!y) return
    const el = ref?.current
    let stop = false
    let frame = 0
    let tries = 0
    const halt = () => { stop = true }
    const step = () => {
      if (stop) return
      setY(y)
      const cur = el ? el.scrollTop : window.scrollY
      if (Math.abs(cur - y) > 2 && ++tries < 60) frame = requestAnimationFrame(step)
    }
    window.addEventListener('touchstart', halt, { passive: true })
    window.addEventListener('wheel', halt, { passive: true })
    frame = requestAnimationFrame(step)
    return () => {
      stop = true
      cancelAnimationFrame(frame)
      window.removeEventListener('touchstart', halt)
      window.removeEventListener('wheel', halt)
    }
  }, [ready, key]) // eslint-disable-line react-hooks/exhaustive-deps
}
