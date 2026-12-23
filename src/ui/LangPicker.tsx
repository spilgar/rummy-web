import { LANGS, setLang, t, useLang, type Lang } from '../i18n'

/** Language switch. The choice is remembered on this device. */
export function LangPicker({ compact }: { compact?: boolean } = {}) {
  const lang = useLang()
  return (
    <label className={'lang-picker' + (compact ? ' compact' : '')}>{!compact && t('lang.label')}
      <select aria-label={t('lang.label')} value={lang} onChange={(e) => setLang(e.target.value as Lang)}>
        {LANGS.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
      </select>
    </label>
  )
}
