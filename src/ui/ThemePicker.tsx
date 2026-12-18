import { t } from '../i18n'
import { THEMES, setTheme, useTheme, type Theme } from './theme'

/** Colour theme switch. The choice is remembered on this device. */
export function ThemePicker() {
  const theme = useTheme()
  return (
    <label className="lang-picker">{t('theme.label')}
      <select value={theme} onChange={(e) => setTheme(e.target.value as Theme)}>
        {THEMES.map((id) => <option key={id} value={id}>{t(`theme.${id}`)}</option>)}
      </select>
    </label>
  )
}
