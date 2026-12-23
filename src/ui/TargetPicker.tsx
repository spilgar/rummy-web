import { useState } from 'react'
import { t } from '../i18n'
import { MAX_TARGET, MIN_TARGET, NO_LIMIT, PRESET_TARGETS } from '../engine/target'

/** Points to win: 500, 1000, no limit, or a number of your own. */
export function TargetPicker({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  const isPreset = PRESET_TARGETS.includes(value)
  const [custom, setCustom] = useState(!isPreset) // a saved or older target that is not a preset shows as custom
  const [text, setText] = useState(!isPreset && value > 0 ? String(value) : '')
  const customOn = custom
  const chip = (n: number, label: string) => (
    <button type="button" key={n} className={'chip-btn' + (!customOn && value === n ? ' on' : '')} onClick={() => { setCustom(false); onChange(n) }}>{label}</button>
  )
  const edit = (s: string) => {
    const clean = s.replace(/\D/g, '').slice(0, 4)
    setText(clean)
    const n = +clean
    if (n >= MIN_TARGET && n <= MAX_TARGET) onChange(n)
  }
  return (
    <div className="target-picker">
      <div className="seg">
        {chip(500, '500')}{chip(1000, '1000')}{chip(NO_LIMIT, '∞')}
        <button type="button" className={'chip-btn' + (customOn ? ' on' : '')} onClick={() => { setCustom(true); if (!text && value >= MIN_TARGET) setText(String(value)) }}>{t('playTo.custom')}</button>
      </div>
      {customOn && (
        <label className="custom-target">
          <input inputMode="numeric" pattern="[0-9]*" value={text} placeholder={`${MIN_TARGET}–${MAX_TARGET}`} aria-label={t('playTo')} onChange={(e) => edit(e.target.value)} /> {t('playTo.pts')}
        </label>
      )}
    </div>
  )
}
