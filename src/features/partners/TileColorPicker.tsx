import { TILE_COLORS, TILE_COLOR_KEYS } from '../../domain/tileColors'
import { cn } from '../../lib/utils'

/** Swatches for a book's tile colour in Sales; "Artist's colour" follows the creator. */
export default function TileColorPicker({ value, onChange }: { value: string; onChange: (color: string) => void }) {
  const swatch = (key: string, label: string, colorClass: string) => <label key={key} title={label}
    className={cn('grid size-9 cursor-pointer place-items-center rounded-full border-2 border-transparent has-checked:border-foreground has-focus-visible:ring-2 has-focus-visible:ring-ring')}>
    <input type="radio" name="tile-color" className="sr-only" aria-label={label} checked={value === key} onChange={() => onChange(key)} />
    <span aria-hidden className={cn('size-6 rounded-full', colorClass)} />
  </label>
  return <div className="grid gap-2 sm:col-span-2">
    <span id="tile-colour-label" className="text-sm font-medium">Tile colour</span>
    <div role="radiogroup" aria-labelledby="tile-colour-label" className="flex flex-wrap gap-1">
      {swatch('', 'Artist’s colour', 'bg-[conic-gradient(var(--color-teal-400),var(--color-orange-400),var(--color-blue-400),var(--color-violet-400),var(--color-rose-400),var(--color-teal-400))]')}
      {TILE_COLOR_KEYS.map((key) => swatch(key, TILE_COLORS[key].name, TILE_COLORS[key].swatch))}
    </div>
    <p className="text-xs text-muted-foreground">The colour of this book’s tile in Sales. Books without one use their artist’s colour.</p>
  </div>
}
