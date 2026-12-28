import { useEffect, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'
import { defaultSizes, panelSizes, type Sizes } from './view'

const key = 'roundstride.layout'
function readSizes() {
  try {
    return panelSizes(JSON.parse(localStorage.getItem(key) ?? 'null'))
  } catch {
    return defaultSizes
  }
}

export function usePanels() {
  const [sizes, setSizes] = useState(readSizes)
  const [collapsed, collapse] = useState(false)
  const [reading, read] = useState(true)
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(sizes))
    } catch {
      /* Private browsing may block storage. */
    }
  }, [sizes])

  function divider(field: keyof Sizes) {
    const across = field === 'problem'
    const change = (value: number) =>
      setSizes((prev) => {
        const next = panelSizes({ ...prev, [field]: value })
        return next[field] === prev[field] ? prev : next
      })
    const min = panelSizes({ [field]: 0 })[field]
    const max = panelSizes({ [field]: 100 })[field]
    return {
      role: 'separator',
      tabIndex: 0,
      className: 'divider ' + field,
      'aria-label': across ? 'Problem width' : 'Test panel height',
      'aria-orientation': across ? ('vertical' as const) : ('horizontal' as const),
      'aria-valuemin': min,
      'aria-valuemax': max,
      'aria-valuenow': sizes[field],
      'aria-valuetext': sizes[field] + '%',
      title: 'Drag or use arrow keys to resize. Double-click to reset.',
      onDoubleClick: () => change(defaultSizes[field]),
      onPointerDown(e: PointerEvent<HTMLDivElement>) {
        if (e.button !== 0) return
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
      },
      onPointerMove(e: PointerEvent<HTMLDivElement>) {
        const grip = e.currentTarget
        if (!grip.hasPointerCapture(e.pointerId)) return
        const box = grip.parentElement!.getBoundingClientRect()
        const fraction = across
          ? (e.clientX - box.left - grip.offsetWidth / 2) / (box.width - grip.offsetWidth)
          : (box.bottom - e.clientY - grip.offsetHeight / 2) / (box.height - grip.offsetHeight)
        change(fraction * 100)
      },
      onKeyDown(e: KeyboardEvent) {
        const values: Record<string, number> = {
          [across ? 'ArrowLeft' : 'ArrowDown']: sizes[field] - 2,
          [across ? 'ArrowRight' : 'ArrowUp']: sizes[field] + 2,
          Home: min,
          End: max,
          Enter: defaultSizes[field],
        }
        if (Object.hasOwn(values, e.key)) {
          e.preventDefault()
          change(values[e.key])
        }
      },
    }
  }
  const style = {
    '--problem': sizes.problem + 'fr',
    '--code': 100 - sizes.problem + 'fr',
    '--editor': 100 - sizes.tests + 'fr',
    '--tests': sizes.tests + 'fr',
  } as CSSProperties
  return { style, collapsed, collapse, reading, read, divider }
}
