import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'

import CorbelDashboard, { type CorbelPalette, type CorbelTheme } from '@/components/ui/corbel-sales-dashboard'

const PALETTES: CorbelPalette[] = ['mono', 'pastel', 'ocean', 'sage']

/** 페이지의 dark 클래스 또는 data-theme 변화가 있을 때만 테마를 따라간다 */
function usePageDark() {
  const [dark, setDark] = useState(false)
  useEffect(() => {
    const html = document.documentElement
    const isDark = () => html.classList.contains('dark') || html.dataset.theme === 'dark'
    let last = isDark()
    const mo = new MutationObserver(() => {
      const now = isDark()
      if (now !== last) {
        last = now
        setDark(now)
      }
    })
    mo.observe(html, { attributes: true, attributeFilter: ['class', 'data-theme'] })
    return () => mo.disconnect()
  }, [])
  return dark
}

export function CorbelMockupPage() {
  const [params] = useSearchParams()
  const pageDark = usePageDark()
  const rawPalette = params.get('palette')
  const palette: CorbelPalette = PALETTES.find((p) => p === rawPalette) ?? 'mono'
  const rawTheme = params.get('theme')
  const theme: CorbelTheme = rawTheme === 'dark' || rawTheme === 'light' ? rawTheme : pageDark ? 'dark' : 'light'

  return (
    <div className="min-h-screen w-full" data-shadcn="">
      <CorbelDashboard
        storeName="Freelance Hub"
        ownerName="김영준"
        palette={palette}
        theme={theme}
      />
    </div>
  )
}
