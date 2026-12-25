import { expect, mock, test } from 'claude-code/testing'

import { datumAus, fristText, liesCockpit } from '../hooks/lesen'

const FLAECHEN = ['terminal', 'desktop', 'vscode', 'mobile'] as const
const BAND = { plugin: 'engpass-leiste', component: 'AbovePrompt', props: { hasSurvey: false } } as const
const JETZT = new Date(2026, 11, 25, 10).getTime()
const SEITE = JSON.stringify({
  text: '<callout>\n<b>🚨 ENGPASS KW 52:</b> <mention url="https://x/1">Lieferung: Stau abbauen</mention> – bleibt. Fertig, wenn der Plan bis <b>Di 22.12., 12:00</b> steht und bis <b>Fr 08.01.2027</b> alles läuft.\n\n<b>Deine 3 Jetzt-Aufgaben:</b> ① 💰 <mention url="x">Angebote nachfassen</mention>: Frist 12.12. ② <mention url="x">Projekt B</mention> – bald ③ <mention url="x">Projekt C</mention> – später<br /><b>Abgeben:</b> → jemand\n</callout>',
})

const umgebung = (on: any, mitNotion = true) => {
  const merk = { context: [] as any[], abrufe: [] as any[] }
  const uhr = mock.clock(on, { now: JETZT })
  mock.store(on)
  on('session.id', () => ({ value: 's1' }))
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('command.register', () => ({ value: { command: 'engpass' } }))
  on('tool.list', () => ({ value: mitNotion ? [{ name: 'mcp__claude_ai_Notion__notion-fetch', description: '', mcp: true }] : [] }))
  on('mcp.call', (_: any, e: any) => { merk.abrufe.push(e); return { value: { content: [{ type: 'text', text: SEITE }], isError: false } } })
  on('prompt.submit', (_: any, e: any) => { merk.context.push(e.context); return { text: e.text } })
  on('ui.render', ($: any, e: any) => { const { Text } = $.ui.resolve(e); return <Text>leer</Text> })
  return { merk, uhr }
}
const lauf = ($: any, args: string) => $.command.run({ command: 'engpass', args, origin: { kind: 'composer' }, presentation: {} })

test('liest nach einmaligem Link das Cockpit und zeigt die Leiste', async ($: any, on: any) => {
  const { merk } = umgebung(on)
  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  expect((await lauf($, 'neu')).text).toContain('noch keine Cockpit-Seite')
  const r = await lauf($, 'https://app.notion.com/p/abc')
  expect(merk.abrufe[0]).toMatchObject({ server: 'claude_ai_Notion', tool: 'notion-fetch', args: { id: 'https://app.notion.com/p/abc' } })
  expect(r.text).toContain('🚨 Engpass: Lieferung: Stau abbauen')
  expect(r.text).toContain('1. Angebote nachfassen\n2. Projekt B\n3. Projekt C')
  for (const surface of FLAECHEN) {
    const ui = await $.ui.mount({ ...BAND, surface })
    expect((await ui.find({ type: 'Text', text: /Lieferung/ }))?.text).toContain('Frist 22.12. verstrichen, nächste 08.01. (noch 14 Tage)')
    await ui.unmount()
  }
})

test('Torfrage nur beim ersten echten Auftrag der Sitzung', async ($: any, on: any) => {
  const { merk } = umgebung(on)
  await lauf($, 'https://app.notion.com/p/abc')
  const p = (kind: string) => $.prompt.submit({ text: 'Bau mir was', origin: { kind }, isMeta: false })
  await p('task-notification')
  await p('composer')
  await p('composer')
  expect(merk.context[0]).toBeUndefined()
  expect(JSON.stringify(merk.context[1])).toContain('Jetzt-Aufgabe: Projekt B')
  expect(merk.context[2]).toBeUndefined()
})

test('ohne Notion von Hand gesetzt', async ($: any, on: any) => {
  umgebung(on, false)
  expect((await lauf($, 'Rechnungen raus bis 31.12.')).text).toContain('Frist 31.12. (noch 6 Tage)')
  expect((await lauf($, 'https://app.notion.com/p/abc')).text).toContain('Notion ist in dieser Sitzung nicht verbunden')
})

test('Datum und kaputte Seite', () => {
  expect(new Date(datumAus('bis 08.01.', JETZT)[0] ?? 0).getFullYear()).toBe(2027)
  expect(fristText([JETZT + 1000], JETZT)).toContain('heute')
  expect(liesCockpit('nichts hier', JETZT)).toBe(null)
})
