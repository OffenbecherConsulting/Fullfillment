import { atom, read, update } from 'claude-code'
import type { EngineInterface, PromptOrigin, Register } from 'claude-code'

import type { Offen } from '../types'
import { alter, einzeilig, fortsetzen, offeneFrage } from './frage'

const PANE = 'entscheidungen'
const TITEL = 'Offene Entscheidungen'
const liste = atom({ plugin: 'entscheidungs-stapel', key: 'liste' } as const, [], { shape: 'liste-1' })
const VON_PERSON: ReadonlySet<PromptOrigin['kind']> = new Set(['composer', 'bridge', 'sdk', 'unclassified'] as const)
const HALTBAR = 30 * 864e5

// Jede Sitzung schreibt nur ihren eigenen Eintrag, so überschreibt keine die andere.
async function lade($: EngineInterface): Promise<Offen[]> {
  const jetzt = await $.clock.now()
  const keys = (await $.store.keys()).filter(k => k.startsWith('f:'))
  const alle = ((await Promise.all(keys.map(k => $.store.get(k)))).filter(Boolean) as Offen[]).sort((a, b) => a.zeit - b.zeit)
  const frisch = alle.filter(o => jetzt - o.zeit <= HALTBAR)
  for (const o of alle) if (!frisch.includes(o)) await $.store.delete(`f:${o.id}`)
  if (JSON.stringify(await read($, liste)) !== JSON.stringify(frisch)) await update($, liste, () => frisch)
  $.ui.status(frisch.length ? `❓ ${frisch.length} offen · /entscheidungen` : undefined)
  return frisch
}

async function weg($: EngineInterface, id: string) {
  if ((await $.store.get(`f:${id}`)) !== undefined) await $.store.delete(`f:${id}`)
  await lade($)
}

async function eintragen($: EngineInterface, frage: string) {
  const id = await $.session.id()
  const pfad = await $.session.root()
  const offen: Offen = {
    id,
    frage,
    thema: String((await $.store.get(`t:${id}`)) ?? 'Ohne Titel'),
    ordner: pfad.split(/[\\/]/).filter(Boolean).pop() ?? pfad,
    pfad,
    zeit: await $.clock.now(),
  }
  await $.store.set(`f:${id}`, offen)
  await lade($)
}

export const register: Register = (on, options) => {
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'entscheidungen', description: 'Offene Fragen aus allen Sitzungen zeigen', immediate: true })
    const offen = await lade($)
    const eigene = await $.session.id()
    if (options.auto_oeffnen !== false && e.surface !== null && offen.some(o => o.id !== eigene)) {
      void $.ui.open({ id: PANE, title: TITEL }).catch(() => undefined)
    }
    $.clock.every(30_000, () => void lade($).catch(() => undefined))
    return next(e)
  })

  // Sobald die Person in der Sitzung antwortet, ist die Frage erledigt.
  on('prompt.submit', async ($, e, next) => {
    const r = await next(e)
    if (r.drop === undefined && !e.command && VON_PERSON.has(e.origin.kind)) {
      const id = await $.session.id()
      if ((await $.store.get(`t:${id}`)) === undefined) await $.store.set(`t:${id}`, einzeilig(e.text, 60))
      await weg($, id)
    }
    return r
  })

  on('turn.complete', async ($, e, next) => {
    const r = await next(e)
    if (e.agentId === undefined && e.reason === 'answer') {
      const frage = offeneFrage(e.answer)
      if (frage) await eintragen($, frage)
    }
    return r
  })

  // Auswahlfragen stehen offen, solange der Dialog wartet.
  on('tool.call', { tool: 'AskUserQuestion' }, async ($, e, next) => {
    await eintragen($, einzeilig(e.questions.map(q => q.question).join(' / '), 280))
    try {
      return await next(e)
    } finally {
      await weg($, await $.session.id())
    }
  })

  on('command.run', { command: 'entscheidungen' }, async $ => {
    const offen = await lade($)
    const jetzt = await $.clock.now()
    const { isPlaced } = await $.ui.open({ id: PANE, title: TITEL })
    if (offen.length === 0) return { text: 'Keine offenen Entscheidungen auf diesem Rechner.' }
    if (isPlaced) return { text: `${offen.length} offen, siehe Seitenfenster.` }
    return { text: offen.map((o, i) => `${i + 1}. ${o.frage}\n   ${o.ordner} · ${o.thema} · ${alter(jetzt - o.zeit)}`).join('\n') }
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Button, Text } = $.ui.resolve(e)
    const offen = await read($, liste)
    const jetzt = await $.clock.now()
    const eigene = await $.session.id()
    return (
      <Box flexDirection="column" gap="md">
        {offen.length === 0 && <Text dimColor>Alles entschieden. Neue Fragen erscheinen hier von selbst.</Text>}
        {offen.map(o => (
          <Box key={o.id} flexDirection="column">
            <Text bold>{o.frage}</Text>
            <Text dimColor>
              {o.id === eigene ? 'Diese Sitzung' : `${o.ordner} · ${o.thema}`} · {alter(jetzt - o.zeit)}
            </Text>
            <Box gap="sm">
              <Button key={`weg-${o.id}`} label="Erledigt" onPress={() => weg($, o.id)} />
              {o.id !== eigene && (
                <Button
                  key={`auf-${o.id}`}
                  label="Befehl zum Fortsetzen kopieren"
                  onPress={async () => {
                    const { isCopied } = await $.ui.copy({ text: fortsetzen(o), surface: e.surface })
                    $.ui.toast(isCopied ? 'Kopiert. Im Terminal einfügen, dann öffnet sich die Sitzung.' : `Kopieren ging nicht: ${fortsetzen(o)}`)
                  }}
                />
              )}
            </Box>
          </Box>
        ))}
      </Box>
    )
  })
}
