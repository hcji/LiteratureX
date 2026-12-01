import { useCallback, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { useT } from '../../i18n'
import { cn } from '../../lib/utils'

const STORAGE_PREFIX = 'literaturex:pane:'

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function readWidth(storageKey: string, fallback: number, min: number, max: number): number {
  try {
    const stored = Number(window.localStorage.getItem(`${STORAGE_PREFIX}${storageKey}`))
    return Number.isFinite(stored) && stored > 0 ? clamp(stored, min, max) : fallback
  } catch {
    return fallback
  }
}

export interface ResizablePane {
  width: number
  onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void
  reset: () => void
}

/**
 * Tracks a draggable pane width and remembers it in localStorage.
 * `edge` is the pane edge that carries the handle: right for a left sidebar, left for a right panel.
 */
export function useResizablePane(
  storageKey: string,
  defaultWidth: number,
  options: { min: number; max: number; edge: 'left' | 'right' }
): ResizablePane {
  const { min, max, edge } = options
  const [width, setWidth] = useState(() => readWidth(storageKey, defaultWidth, min, max))
  const widthRef = useRef(width)
  widthRef.current = width

  const onPointerDown = useCallback(
    (event: ReactPointerEvent<HTMLElement>) => {
      if (event.button !== 0) return
      event.preventDefault()
      const startX = event.clientX
      const startWidth = widthRef.current
      let latest = startWidth
      const previousCursor = document.body.style.cursor
      const previousSelect = document.body.style.userSelect

      const move = (moveEvent: PointerEvent): void => {
        const delta = edge === 'right' ? moveEvent.clientX - startX : startX - moveEvent.clientX
        latest = clamp(startWidth + delta, min, max)
        widthRef.current = latest
        setWidth(latest)
      }
      const stop = (): void => {
        window.removeEventListener('pointermove', move)
        window.removeEventListener('pointerup', stop)
        window.removeEventListener('pointercancel', stop)
        window.removeEventListener('blur', stop)
        document.body.style.cursor = previousCursor
        document.body.style.userSelect = previousSelect
        try {
          window.localStorage.setItem(`${STORAGE_PREFIX}${storageKey}`, String(latest))
        } catch {
          /* resizing still works when storage is unavailable */
        }
      }

      document.body.style.cursor = 'col-resize'
      document.body.style.userSelect = 'none'
      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', stop)
      window.addEventListener('pointercancel', stop)
      window.addEventListener('blur', stop)
    },
    [edge, max, min, storageKey]
  )

  const reset = useCallback(() => {
    widthRef.current = defaultWidth
    setWidth(defaultWidth)
    try {
      window.localStorage.removeItem(`${STORAGE_PREFIX}${storageKey}`)
    } catch {
      /* ignore */
    }
  }, [defaultWidth, storageKey])

  return { width, onPointerDown, reset }
}

export function PaneResizeHandle({
  edge,
  onPointerDown,
  onDoubleClick,
  className,
  indicatorClassName
}: {
  edge: 'left' | 'right'
  onPointerDown: ResizablePane['onPointerDown']
  onDoubleClick: () => void
  className?: string
  indicatorClassName?: string
}) {
  const { t } = useT()
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      title={t('common.resizePane')}
      onPointerDown={onPointerDown}
      onDoubleClick={onDoubleClick}
      className={cn(
        'group/handle absolute inset-y-0 z-30 w-1 cursor-col-resize touch-none select-none bg-transparent transition-colors',
        'before:absolute before:inset-y-0 before:-left-0.5 before:-right-0.5 before:content-[""]',
        'hover:bg-primary/45 active:bg-primary/65',
        edge === 'right' ? '-right-0.5' : '-left-0.5',
        className
      )}
    >
      <span
        aria-hidden
        className={cn(
          'pointer-events-none absolute left-1/2 top-1/2 h-7 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-muted-foreground/25 transition-colors group-hover/handle:bg-primary/55',
          indicatorClassName
        )}
      />
    </div>
  )
}
