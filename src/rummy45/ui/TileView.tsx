import type { Tile } from '../engine/tiles'

interface Props {
  tile: Tile
  selected?: boolean
  /** For a joker on the table: what it stands for, e.g. "red 5". */
  standsFor?: string
  small?: boolean
  onClick?: () => void
  title?: string
}

export function TileView({ tile, selected, standsFor, small, onClick, title }: Props) {
  const joker = tile.num === null
  const cls = ['tile', joker ? 'joker' : tile.color, selected && 'selected', small && 'small', standsFor && 'has-stands', onClick && 'clickable']
    .filter(Boolean)
    .join(' ')
  return (
    <button className={cls} onClick={onClick} disabled={!onClick} title={title ?? standsFor} data-testid={`tile-${tile.id}`}>
      <span className="num">{joker ? '☺' : tile.num}</span>
      {!joker && <span className="pip" />}
      {standsFor && <span className="stands">{standsFor}</span>}
    </button>
  )
}
