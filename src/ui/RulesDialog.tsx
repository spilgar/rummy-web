import { useEffect, useState } from 'react'
import type { RuleConfig } from '../engine/game'

const SEEN_KEY = 'rummy45:tip:v1'

export function RulesDialog({ rules, onClose }: { rules: RuleConfig; onClose: () => void }) {
  const discardRule =
    rules.takeDiscard === 'always'
      ? 'Anyone may take the last discard, with no strings attached.'
      : rules.takeDiscard === 'opened'
        ? 'Only a player who has opened may take the last discard, with no strings attached.'
        : 'Before you open you may take only the last discard. After opening you may take any discard except the very first, along with every tile above it. A tile you take must be melded that turn.'
  return (
    <div className="overlay" onClick={onClose}>
      <div className="dialog rules" onClick={(e) => e.stopPropagation()}>
        <h2>How to play</h2>
        <h3>Your turn</h3>
        <p>Draw from the stock (or take a discard), meld if you can, then discard one tile. Drag tiles, or tap to select.</p>
        <h3>Opening</h3>
        <p>
          Your first meld needs {rules.openingPoints} points{rules.openingNeedsRun ? ' and at least one run' : ''}. For opening, tiles count:
        </p>
        <ul>
          <li>2 to 9 = 5 points</li>
          <li>10 to 13 = 10 points</li>
          <li>Ace = 5 in a low run (A-2-3), 10 in a high run (Q-K-A), 25 in a set</li>
          <li>Joker = the tile it replaces</li>
        </ul>
        <p>The Open button appears on the table once your selected tiles are enough. On the turn you open you can't add to other players' melds, and you must keep at least 2 tiles in hand, so you can't go out that turn.</p>
        <h3>Melds</h3>
        <p>A run is 3 or more consecutive tiles of one colour. A set is 3 or 4 tiles of the same number in different colours. After opening you can add to any meld and swap a joker for the real tile.</p>
        <h3>Discard pile</h3>
        <p>{discardRule}</p>
        <h3>Ending a round</h3>
        <p>The round ends when a player gets rid of their last tile by discarding it{rules.closeBonus ? `, which earns +${rules.closeBonus}` : ''}, or when the stock runs out.</p>
        <p>
          Each player scores the face value of the tiles they melded
          {rules.trumpBonus ? `, plus ${rules.trumpBonus} for melding the twin of the face-up trump tile (the "atu")` : ''}
          {rules.handPenalty ? ', minus the face value of the tiles left in hand' : ''}
          {rules.notOpenedPenalty ? `, minus ${rules.notOpenedPenalty} if they never opened` : ''}.
        </p>
        {rules.doubleOnAceOrJokerTrump && <p>If the trump is an ace or a joker, it's a double round: melded tiles and the bonuses count twice{rules.handPenalty ? ', but the penalty for tiles left in hand does not' : ''}.</p>}
        <div className="dialog-actions"><button className="primary" onClick={onClose}>Got it</button></div>
      </div>
    </div>
  )
}

/** One-time hint shown above the table on the first game. */
export function FirstRunTip({ rules, onRules }: { rules: RuleConfig; onRules: () => void }) {
  const [open, setOpen] = useState(() => { try { return !localStorage.getItem(SEEN_KEY) } catch { return false } })
  const dismiss = () => { try { localStorage.setItem(SEEN_KEY, '1') } catch { /* ignore */ } setOpen(false) }
  // Never get in the way: the first tap anywhere else (draw, drag, ...) dismisses the tip for good.
  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => { if (!(e.target as HTMLElement | null)?.closest?.('.tip')) dismiss() }
    document.addEventListener('pointerdown', onDown, true)
    return () => document.removeEventListener('pointerdown', onDown, true)
  }, [open]) // eslint-disable-line
  if (!open) return null
  return (
    <div className="tip" role="note">
      <span>Drag tiles to arrange them, onto the table to meld, or onto the discard pile to finish your turn. Opening needs {rules.openingPoints} points{rules.openingNeedsRun ? ' and a run' : ''}.</span>
      <button onClick={onRules}>Rules</button>
      <button onClick={dismiss} aria-label="Dismiss">✕</button>
    </div>
  )
}
