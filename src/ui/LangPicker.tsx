import { LANGS, setLang, t, useLang, type Lang } from '../i18n'

/** Language switch. The choice is remembered on this device. */
export function LangPicker() {
  const lang = useLang()
  return (
    <label className="lang-picker">{t('lang.label')}
      <select value={lang} onChange={(e) => setLang(e.target.value as Lang)}>
        {LANGS.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
      </select>
    </label>
  )
}
