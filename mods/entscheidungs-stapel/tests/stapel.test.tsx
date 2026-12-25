import { expect, mock, test } from 'claude-code/testing'

import { alter, offeneFrage } from '../hooks/frage'

const JETZT = 1_800_000_000_000
const PANE = { plugin: 'entscheidungs-stapel', component: 'Pane', requestId: 'entscheidungen', props: { title: 'Offene Entscheidungen', isFocused: false, bodyColumns: 40, placement: 'dock', scroll: { offset: 0, bodyRows: 20 }, view: {} } } as const
const FREMD = { id: 's2', frage: 'Soll ich die Mail senden?', thema: 'Mail an Kunden', ordner: 'kurse', pfad: "/arbeit/phil's kurse", zeit: JETZT - 7_200_000 }

const umgebung = (on: any, store = {}) => {
  const merk = { status: '' as any, kopiert: '', offen: 0, waehrend: '' as any }
  mock.clock(on, { now: JETZT })
  mock.store(on, store)
  on('session.id', () => ({ value: 's1' }))
  on('session.root', () => ({ value: '/arbeit/web' }))
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('command.register', () => ({ value: { command: 'entscheidungen' } }))
  on('ui.open', () => { merk.offen++; return { value: { isPlaced: true } } })
  on('ui.status', (_: any, e: any) => { merk.status = e.text; return { value: undefined } })
  on('ui.toast', () => ({ value: undefined }))
  on('ui.copy', (_: any, e: any) => { merk.kopiert = e.text; return { value: { isCopied: true } } })
  on('prompt.submit', (_: any, e: any) => ({ text: e.text }))
  on('turn.complete', (_: any, e: any) => ({ text: e.answer }))
  on('tool.call', () => { merk.waehrend = merk.status; return { result: {} } })
  return merk
}
const ende = ($: any, answer: string, x = {}) => $.turn.complete({ answer, durationMs: 1, isAborted: false, turnId: 't', reason: 'answer', ...x })
const start = ($: any) => $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
const sagt = ($: any, text: string) => $.prompt.submit({ text, origin: { kind: 'composer' }, isMeta: false })

test('Frage kommt auf den Stapel und verschwindet mit der Antwort', async ($: any, on: any) => {
  const merk = umgebung(on)
  await start($)
  expect(merk.offen).toBe(0)
  await sagt($, 'Bau die Landingpage')
  await ende($, 'Fertig.\n\nSoll ich sie veröffentlichen?')
  expect(merk.status).toContain('1 offen')
  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect(await ui.find({ type: 'Text', text: /veröffentlichen/ })).toBeDefined()
    await ui.unmount()
  }
  await ende($, 'Und du?', { agentId: 'x' })
  await sagt($, 'Ja')
  expect(merk.status).toBeUndefined()
})

test('zeigt Fragen anderer Sitzungen, kopiert den Befehl, hakt ab', async ($: any, on: any) => {
  const merk = umgebung(on, { 'f:s2': FREMD, 'f:alt': { ...FREMD, id: 'alt', zeit: JETZT - 40 * 864e5 } })
  await start($)
  expect(merk.offen).toBe(1)
  expect(merk.status).toContain('1 offen')
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /kurse · Mail an Kunden · vor 2 Std\./ })).toBeDefined()
  await ui.press({ key: 'auf-s2' })
  expect(merk.kopiert).toBe("cd '/arbeit/phil'\\''s kurse' && claude --resume s2")
  await ui.press({ key: 'weg-s2' })
  expect(await ui.find({ type: 'Text', text: /Alles entschieden/ })).toBeDefined()
  await ui.unmount()
})

test('Auswahlfrage steht offen, solange sie wartet', async ($: any, on: any) => {
  const merk = umgebung(on)
  await $.tool.call({ tool: 'AskUserQuestion', questions: [{ question: 'A oder B?', header: 'x', multiSelect: false, options: [] }] })
  expect(merk.waehrend).toContain('1 offen')
  expect(merk.status).toBeUndefined()
})

test('erkennt nur echte Schlussfragen', () => {
  expect(offeneFrage('Warum? Darum.\n\nA.\n\nB.\n\nC.')).toBe(null)
  expect(offeneFrage('Alles fertig.')).toBe(null)
  expect(offeneFrage('Steht am 22.12. bereit. **Soll ich starten?** Dann lege ich los.')).toBe('Soll ich starten?')
  expect(offeneFrage('Siehe https://x.de/?a=1')).toBe(null)
  expect(alter(864e5)).toBe('vor 1 Tag')
})
