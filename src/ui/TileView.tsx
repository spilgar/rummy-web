import type { Tile } from '../engine/tiles'

interface Props {
  tile: Tile
  selected?: boolean
  /** For a joker on the table: what it stands for, e.g. "red 5". */
  standsFor?: string
  small?: boolean
  /** Just played: pops in with a short highlight. */
  fresh?: boolean
  onClick?: () => void
  className?: string
  onPointerDown?: (e: React.PointerEvent) => void
  title?: string
}

export function TileView({ tile, selected, standsFor, small, fresh, onClick, className, onPointerDown, title }: Props) {
  const joker = tile.num === null
  const cls = ['tile', joker ? 'joker' : tile.color, selected && 'selected', small && 'small', fresh && 'fresh', standsFor && 'has-stands', onClick && 'clickable', className]
    .filter(Boolean)
    .join(' ')
  return (
    <button className={cls} onClick={onClick} onPointerDown={onPointerDown} disabled={!onClick} title={title ?? standsFor} data-testid={`tile-${tile.id}`}>
      <span className="num">{joker ? '★' : tile.num}</span>
      {!joker && <span className={'pip pip-' + tile.color} />}
      {standsFor && <span className="stands">{standsFor}</span>}
    </button>
  )
}
