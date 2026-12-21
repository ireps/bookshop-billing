import { useState } from 'react'
import { cn } from '../lib/utils'

export interface Bar { key: string; label: string; value: number }

/**
 * One-series bar chart in SVG (attributes only: the app's security setting blocks inline styles).
 * Tap or focus a bar to read its value above the chart; the largest bar is labelled. The table
 * under each chart holds every figure, so the chart is never the only way to read them.
 */
export default function BarChart({ bars, label, format, horizontal = false }: { bars: Bar[]; label: string; format: (value: number) => string; horizontal?: boolean }) {
  const [picked, setPicked] = useState('')
  if (bars.length === 0) return null
  const max = Math.max(...bars.map((bar) => bar.value), 0)
  const scale = (value: number, size: number) => max > 0 ? Math.max(0, value) / max * size : 0
  const largest = bars.reduce((best, bar) => bar.value > best.value ? bar : best, bars[0])
  const shown = bars.find((bar) => bar.key === picked)
  const caption = shown ? `${shown.label}: ${format(shown.value)}` : 'Tap a bar to see its amount.'
  const pick = (key: string) => setPicked((current) => current === key ? '' : key)
  const barProps = (bar: Bar) => ({
    role: 'button', tabIndex: 0, 'aria-label': `${bar.label}: ${format(bar.value)}`, 'aria-pressed': bar.key === picked,
    onClick: () => pick(bar.key), onKeyDown: (event: React.KeyboardEvent) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); pick(bar.key) } },
    className: 'cursor-pointer outline-none focus-visible:[&>path]:stroke-foreground',
  })
  const fill = (bar: Bar) => cn(bar.key === picked ? 'fill-teal-800' : 'fill-teal-600')

  if (horizontal) {
    const row = 36, labelWidth = 170, valueWidth = 110, width = 720, plot = width - labelWidth - valueWidth
    return <figure className="grid gap-2" aria-label={label}>
      <p className="text-sm text-muted-foreground tabular-nums" aria-live="polite">{caption}</p>
      <svg viewBox={`0 0 ${width} ${bars.length * row}`} className="w-full" role="group" aria-label={label}>
        {bars.map((bar, index) => {
          const y = index * row
          const length = scale(bar.value, plot)
          const end = labelWidth + length
          // Rounded at the data end (right), square at the baseline.
          const path = length > 4
            ? `M${labelWidth},${y + 8} H${end - 4} Q${end},${y + 8} ${end},${y + 12} V${y + row - 12} Q${end},${y + row - 8} ${end - 4},${y + row - 8} H${labelWidth} Z`
            : `M${labelWidth},${y + 8} h${length} v${row - 16} h${-length} Z`
          return <g key={bar.key} {...barProps(bar)}>
            <rect x={0} y={y} width={width} height={row} className="fill-transparent" />
            <text x={labelWidth - 10} y={y + row / 2} textAnchor="end" dominantBaseline="middle" className="fill-foreground text-[13px]">{bar.label.length > 22 ? `${bar.label.slice(0, 21)}…` : bar.label}</text>
            <path d={path} className={fill(bar)} />
            <text x={end + 8} y={y + row / 2} dominantBaseline="middle" className="fill-muted-foreground text-[13px] tabular-nums">{format(bar.value)}</text>
          </g>
        })}
        <line x1={labelWidth} x2={labelWidth} y1={0} y2={bars.length * row} className="stroke-border" strokeWidth={1} />
      </svg>
    </figure>
  }

  const width = 720, height = 220, top = 24, bottom = 28, plot = height - top - bottom
  const slot = width / bars.length
  const barWidth = Math.max(4, Math.min(48, slot - 2))
  const every = Math.ceil(bars.length / 10)
  return <figure className="grid gap-2" aria-label={label}>
    <p className="text-sm text-muted-foreground tabular-nums" aria-live="polite">{caption}</p>
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full" role="group" aria-label={label}>
      <line x1={0} x2={width} y1={top + plot} y2={top + plot} className="stroke-border" strokeWidth={1} />
      {bars.map((bar, index) => {
        const x = index * slot + (slot - barWidth) / 2
        const length = scale(bar.value, plot)
        const y = top + plot - length
        const r = Math.min(4, length, barWidth / 2)
        // Rounded at the data end (top), anchored square to the baseline.
        const path = `M${x},${top + plot} V${y + r} Q${x},${y} ${x + r},${y} H${x + barWidth - r} Q${x + barWidth},${y} ${x + barWidth},${y + r} V${top + plot} Z`
        return <g key={bar.key} {...barProps(bar)}>
          <rect x={index * slot} y={0} width={slot} height={height} className="fill-transparent" />
          {length > 0 && <path d={path} className={fill(bar)} />}
          {(bar.key === largest.key && bar.value > 0) && <text x={x + barWidth / 2} y={y - 6} textAnchor="middle" className="fill-foreground text-[12px] tabular-nums">{format(bar.value)}</text>}
          {index % every === 0 && <text x={x + barWidth / 2} y={height - 8} textAnchor="middle" className="fill-muted-foreground text-[12px]">{bar.label}</text>}
        </g>
      })}
    </svg>
  </figure>
}
