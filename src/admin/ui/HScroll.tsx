import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'

/**
 * Khung cuộn ngang thân thiện với chuột máy tính:
 * hiện thanh cuộn mảnh (.scroll-thin) và nút ‹ / › khi nội dung tràn ngang.
 */
export function HScroll({
  children,
  className = '',
  innerClassName = '',
  stepPx = 320,
}: {
  children: ReactNode
  className?: string
  innerClassName?: string
  stepPx?: number
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [canLeft, setCanLeft] = useState(false)
  const [canRight, setCanRight] = useState(false)

  const sync = useCallback(() => {
    const el = ref.current
    if (!el) return
    setCanLeft(el.scrollLeft > 2)
    setCanRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 2)
  }, [])

  useEffect(() => {
    sync()
    const el = ref.current
    if (!el) return
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(sync)
      ro.observe(el)
      return () => ro.disconnect()
    }
    window.addEventListener('resize', sync)
    return () => window.removeEventListener('resize', sync)
  }, [sync, children])

  const nudge = (dir: -1 | 1) => {
    const el = ref.current
    if (!el) return
    el.scrollBy?.({ left: dir * stepPx, behavior: 'smooth' })
  }

  return (
    <div className={`relative ${className}`}>
      <div
        ref={ref}
        onScroll={sync}
        className={`scroll-thin overflow-x-auto pb-2.5 ${innerClassName}`}
      >
        {children}
      </div>
      {canLeft && (
        <button
          type="button"
          onClick={() => nudge(-1)}
          aria-label="Cuộn sang trái"
          className="absolute top-1/2 left-1 z-10 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-mist bg-paper/95 text-[18px] font-semibold text-ink shadow-md backdrop-blur-sm transition-colors hover:border-ink/40 hover:bg-fog md:flex"
        >
          ‹
        </button>
      )}
      {canRight && (
        <button
          type="button"
          onClick={() => nudge(1)}
          aria-label="Cuộn sang phải"
          className="absolute top-1/2 right-1 z-10 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-mist bg-paper/95 text-[18px] font-semibold text-ink shadow-md backdrop-blur-sm transition-colors hover:border-ink/40 hover:bg-fog md:flex"
        >
          ›
        </button>
      )}
    </div>
  )
}
