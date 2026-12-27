// Writes docs/_data/settings.json from the server's settings list. Run: node tools/settings_docs.ts
import { writeFileSync } from 'node:fs'
import { PRESETS, SETTINGS, type SettingDef } from '../server/src/settings.ts'

const show = (value: unknown) => value === '' ? 'empty' : value === true ? 'on' : value === false ? 'off' : String(value)
const rows = (SETTINGS as readonly SettingDef[]).map(s => ({
  key: s.key, group: s.group, label: s.label, help: s.help, appliesTo: s.appliesTo, classic: show(s.default),
  range: s.type === 'choice' ? s.choices.join(', ') : s.type === 'bool' ? 'on, off' : s.type === 'string' ? 'text' : `${s.min} to ${s.max}`,
  friends: show((PRESETS.friends as Record<string, unknown>)[s.key] ?? s.default),
  solo: show((PRESETS.solo as Record<string, unknown>)[s.key] ?? s.default),
}))
writeFileSync(new URL('../docs/_data/settings.json', import.meta.url), JSON.stringify(rows, null, 1) + '\n')
console.log(rows.length + ' settings')
