import { expect, mock, test } from 'claude-code/testing'

import { ampel, buche, erfahrung } from '../hooks/rechnen'

const FLAECHEN = ['terminal', 'desktop', 'vscode', 'mobile'] as const
const GRENZEN = { gelbUsd: 5, rotUsd: 20, gelbCr: 50, rotCr: 200 }
const TOOL = 'mcp__kosten-ampel__kosten_schaetzung'

const umgebung = (on: any, mess: { usd: number }) => {
  const uhr = mock.clock(on, { now: 1_800_000_000_000 })
  mock.store(on)
  on('session.id', () => ({ value: 's1' }))
  on('session.root', () => ({ value: '/arbeit/kurse' }))
  on('session.usage', () => ({ value: { startedAt: 0, context: {}, rateLimits: [], cost: { usd: mess.usd } } }))
  on('session.measure', (_: any, e: any) => ({ changed: e.changed }))
  on('ui.toast', () => ({ value: undefined }))
  on('tool.call', () => ({ result: 'erzeugt' }))
  return uhr
}

test('schätzt, zählt mit und schließt mit der Projektsumme ab', async ($: any, on: any) => {
  const mess = { usd: 1 }
  umgebung(on, mess)
  const r = await $.tool.call({
    tool: TOOL, titel: '10 Kursclips', projekt: 'Kurs', umfang: 'mittel', claude_usd_min: 2, claude_usd_max: 4, bezahlte_aufrufe: 10,
    posten: [{ dienst: 'Higgsfield', was: '10 Clips, Modell A', max: 60, einheit: 'Credits' }],
  })
  expect(r.result).toContain('💶 **10 Kursclips** 🟡 60 Credits (Higgsfield: 10 Clips, Modell A) · Claude ca. 2,00–4,00 $ (grobe Annahme)')

  await $.tool.call({ tool: 'mcp__Higgsfield__generate_video_batch', items: [{}, {}, {}] })
  mess.usd = 3.5
  for (const surface of FLAECHEN) {
    await $.session.measure({ context: {}, rateLimits: [{ kind: 'seven_day', percentUsed: 61 }], cost: { usd: 3.5 }, changed: ['cost'] })
    const ui = await $.ui.mount({ plugin: 'kosten-ampel', component: 'AbovePrompt', props: { hasSurvey: false }, surface })
    const t = (await ui.find({ type: 'Text', text: /Kursclips/ }))?.text
    expect(t).toContain('2,50 $ von ca. 2,00–4,00 $')
    expect(t).toContain('3 von 10 erzeugt')
    expect(t).toContain('Wochenlimit 61 %')
    await ui.unmount()
  }
  const ende = await $.tool.call({ tool: TOOL, fertig: true })
  expect(ende.result).toContain('fertig: Claude 2,50 $ (geschätzt 2,00–4,00 $) · 3 bezahlte Erzeugungen · Projekt „Kurs“ gesamt 2,50 $')
  const k = await $.command.run({ command: 'kosten', args: '', origin: { kind: 'composer' }, presentation: {} })
  expect(k.text).toContain('- Kurs: 2,50 $')
  expect(k.text).toContain('- kurse: 1,00 $')
})

test('bezahlte Erzeugung ohne Schätzung wird einmal angehalten, Preisabfragen nie', async ($: any, on: any) => {
  const uhr = umgebung(on, { usd: 0 })
  expect((await $.tool.call({ tool: 'mcp__E__creative_generate_video', estimate_only: true })).deny).toBeUndefined()
  expect((await $.tool.call({ tool: 'mcp__H__estimate_video_cost', params: {} })).deny).toBeUndefined()
  expect((await $.tool.call({ tool: 'Bash', command: 'ls' })).deny).toBeUndefined()
  expect((await $.tool.call({ tool: 'mcp__H__generate_image', params: {} })).deny).toContain('Kosten-Ampel')
  expect((await $.tool.call({ tool: 'mcp__H__generate_image', params: {} })).deny).toContain('Kosten-Ampel')
  await uhr.advance(5000)
  expect((await $.tool.call({ tool: 'mcp__H__generate_image', params: {} })).deny).toBeUndefined()
})

test('wiederkehrender Ablauf zeigt den Monat und wird rot', async ($: any, on: any) => {
  umgebung(on, { usd: 0 })
  const r = await $.tool.call({ tool: TOOL, titel: 'Montagsbericht', umfang: 'klein', claude_usd_min: 1, claude_usd_max: 2, laeufe_pro_monat: 20 })
  expect(r.result).toContain('pro Monat bei 20 Läufen: Claude 20,00–40,00 $')
  expect(r.result).toContain('🔴')
  expect(r.result).toContain('frag nach dem Go')
})

test('ohne größeren Auftrag bleibt die Leiste weg', async ($: any, on: any) => {
  umgebung(on, { usd: 0.4 })
  on('ui.render', ($: any, e: any) => { const { Text } = $.ui.resolve(e); return <Text>leer</Text> })
  await $.session.measure({ context: {}, rateLimits: [], cost: { usd: 0.4 }, changed: ['cost'] })
  const ui = await $.ui.mount({ plugin: 'kosten-ampel', component: 'AbovePrompt', props: { hasSurvey: false }, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /Sitzung/ })).toBeUndefined()
  await ui.unmount()
})

test('Rechenregeln', () => {
  expect(ampel({ min: 1, max: 4 }, [], 0, GRENZEN)).toBe('🟢')
  expect(ampel(null, [{ dienst: 'x', was: '', min: 0, max: 250, einheit: 'Credits' }], 0, GRENZEN)).toBe('🔴')
  const a = (istUsd: number, fertig = true) => ({ umfang: 'gross', istUsd, fertig }) as any
  expect(erfahrung([a(3), a(5)], 'gross')).toBe(null)
  expect(erfahrung([a(3), a(5), a(9), a(99, false)], 'gross')).toEqual({ min: 3, max: 9, n: 3 })
  const b = { ordner: 'o', letzte: 5, summe: 5, nachProjekt: { p: 5 }, zeit: 0 }
  expect(buche(b, 7, 'p', 1).plus).toBe(2)
  expect(buche(b, 1, 'p', 1).buch.summe).toBe(6)
})
