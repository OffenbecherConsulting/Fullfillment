import { expect, mock, test } from 'claude-code/testing'

import { istEinfach } from '../hooks/regeln'

const FLAECHEN = ['terminal', 'desktop', 'vscode', 'mobile'] as const
const BAND = { plugin: 'modell-waechter', component: 'AbovePrompt', props: { hasSurvey: false } } as const

const umgebung = (on: any, modell: string, art = 'einfache Routinearbeit') => {
  const merk = { toasts: [] as string[], fragen: 0, fill: '', spawn: [] as any[] }
  const uhr = mock.clock(on, { now: 1_000_000 })
  on('session.id', () => ({ value: 's1' }))
  on('session.model', () => ({ value: modell }))
  on('model.classify', () => { merk.fragen++; return { value: art } })
  on('session.measure', (_: any, e: any) => ({ changed: e.changed }))
  on('ui.toast', (_: any, e: any) => { merk.toasts.push(e.text); return { value: undefined } })
  on('ui.notify', () => ({ value: undefined }))
  on('prompt.fill', (_: any, e: any) => { merk.fill = e.text; return { isFilled: true, text: e.text, cursor: 0 } })
  on('prompt.submit', (_: any, e: any) => ({ text: e.text }))
  on('agent.spawn', (_: any, e: any) => { merk.spawn.push(e); return { model: e.model ?? e.parentModel, agentId: 'a' } })
  on('ui.render', ($: any, e: any) => { const { Text } = $.ui.resolve(e); return <Text>leer</Text> })
  return { merk, uhr }
}
const prompt = (text: string, kind = 'composer') => ({ text, origin: { kind }, isMeta: false })
const agent = (description: string, x = {}) => ({ tool_use_id: 't', prompt: 'p', description, subagentType: 'general-purpose', provider: 'x', parentModel: 'claude-opus-x', ...x })

test('warnt bei Routinearbeit auf teurem Modell und füllt nur das Eingabefeld', async ($: any, on: any) => {
  const { merk, uhr } = umgebung(on, 'claude-opus-x')
  await $.prompt.submit(prompt('Formatiere bitte diese Liste mit Namen um'))
  await uhr.advance(5)
  for (const surface of FLAECHEN) {
    const ui = await $.ui.mount({ ...BAND, surface })
    expect((await ui.find({ type: 'Text', text: /Routinearbeit/ }))?.text).toContain('Opus')
    await ui.unmount()
  }
  await $.prompt.submit(prompt('Und jetzt noch einmal dasselbe bitte'))
  await uhr.advance(5)
  expect(merk.fragen).toBe(1)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.press({ key: 'wechseln' })
  expect(merk.fill).toBe('/model sonnet')
  await ui.unmount()
})

test('schweigt bei günstigem Modell und bei anspruchsvoller Arbeit', async ($: any, on: any) => {
  const { merk } = umgebung(on, 'claude-sonnet-x')
  await $.prompt.submit(prompt('Formatiere bitte diese Liste mit Namen um'))
  expect(merk.fragen).toBe(0)
  expect(merk.toasts).toEqual([])
})

test('Kostenalarm bei schnellem Verbrauch, höchstens einmal je 10 Minuten', async ($: any, on: any) => {
  const { merk, uhr } = umgebung(on, 'claude-opus-x')
  const m = (usd: number) => $.session.measure({ context: {}, rateLimits: [], cost: { usd }, changed: ['cost'] })
  await m(1)
  await uhr.advance(60_000)
  await m(6)
  expect(merk.toasts.length).toBe(0)
  await uhr.advance(60_000)
  await m(12)
  await m(20)
  expect(merk.toasts.length).toBe(1)
  expect(merk.toasts[0]).toContain('11,00 $')
})

test('meldet viele teure Subagenten, stellt ohne Erlaubnis nichts um', async ($: any, on: any) => {
  const { merk, uhr } = umgebung(on, 'claude-opus-x')
  for (let i = 0; i < 4; i++) await $.agent.spawn(agent('Architektur entwerfen'))
  expect(merk.toasts.length).toBe(1)
  expect(merk.toasts[0]).toContain('4 Subagenten')
  expect(merk.spawn[0].model).toBeUndefined()
})

test('stellt einfache Subagenten um, wenn eingeschaltet', { options: { auto_umstellen: true } }, async ($: any, on: any) => {
  const { merk, uhr } = umgebung(on, 'claude-opus-x')
  await $.agent.spawn(agent('Dateien auflisten und zählen: Liste'))
  await $.agent.spawn(agent('Architektur entwerfen'))
  expect(merk.spawn.map((s: any) => s.model)).toEqual(['sonnet', undefined])
})

test('Einordnung', () => {
  expect(istEinfach('general-purpose', 'Suche alle Rechnungen')).toBe(true)
  expect(istEinfach('general-purpose', 'Suche und analysiere Fehler')).toBe(false)
  expect(istEinfach('Explore', 'egal')).toBe(true)
})
