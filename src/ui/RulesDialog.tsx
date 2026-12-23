import { useEffect, useState } from 'react'
import type { RuleConfig } from '../engine/game'
import { t, useLang } from '../i18n'

const SEEN_KEY = 'rummy45:tip:v1'

export function RulesDialog({ rules, onClose }: { rules: RuleConfig; onClose: () => void }) {
  useLang()
  const discardRule = t(rules.takeDiscard === 'always' ? 'r.d.always' : rules.takeDiscard === 'opened' ? 'r.d.opened' : 'r.d.meld')
  return (
    <div className="overlay" onClick={onClose}>
      <div className="dialog rules" onClick={(e) => e.stopPropagation()}>
        <h2>{t('r.title')}</h2>
        <h3>{t('r.turnH')}</h3>
        <p>{t('r.turn')}</p>
        <h3>{t('r.openH')}</h3>
        <p>{t('r.open', { n: rules.openingPoints, run: rules.openingNeedsRun ? t('r.open.run') : '' })}</p>
        <ul>
          <li>{t('r.v1')}</li>
          <li>{t('r.v2')}</li>
          <li>{t('r.v3')}</li>
          <li>{t('r.v4')}</li>
        </ul>
        <p>{t('r.openBtn')}</p>
        <h3>{t('r.meldsH')}</h3>
        <p>{t('r.melds')}</p>
        <h3>{t('r.discardH')}</h3>
        <p>{discardRule}</p>
        <h3>{t('r.endH')}</h3>
        <p>{t('r.end', { bonus: rules.closeBonus ? t('r.end.bonus', { n: rules.closeBonus }) : '' })}</p>
        <p>
          {t('r.score', {
            trump: rules.trumpBonus ? t('r.score.trump', { n: rules.trumpBonus }) : '',
            hand: rules.handPenalty ? t('r.score.hand') : '',
            never: rules.notOpenedPenalty ? t('r.score.never', { n: rules.notOpenedPenalty }) : '',
          })}
        </p>
        {rules.doubleOnAceOrJokerTrump && <p>{t('r.double', { hand: rules.handPenalty ? t('r.double.hand') : '' })}</p>}
        <div className="dialog-actions"><button className="primary" onClick={onClose}>{t('r.gotIt')}</button></div>
      </div>
    </div>
  )
}

/** One-time hint shown above the table on the first game. */
export function FirstRunTip({ rules, onRules }: { rules: RuleConfig; onRules: () => void }) {
  useLang()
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
      <span>{t('tip', { n: rules.openingPoints, run: rules.openingNeedsRun ? t('tip.run') : '' })}</span>
      <button onClick={onRules}>{t('rulesBtn')}</button>
      <button onClick={dismiss} aria-label={t('dismiss')}>✕</button>
    </div>
  )
}
