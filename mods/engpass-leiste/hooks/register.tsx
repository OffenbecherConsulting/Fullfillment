import { atom, read, update } from 'claude-code'
import type { EngineInterface, PromptOrigin, Register } from 'claude-code'

import type { Engpass } from '../types'
import { datumAus, fristText, istAlt, kuerze, liesCockpit, torfrage } from './lesen'

const engpass = atom({ plugin: 'engpass-leiste', key: 'engpass' } as const, null, { shape: 'engpass-1' })
const aus = atom({ plugin: 'engpass-leiste', key: 'aus' } as const, false)
const gefragt = atom({ plugin: 'engpass-leiste', key: 'gefragt' } as const, '')

const VON_PERSON: ReadonlySet<PromptOrigin['kind']> = new Set(['composer', 'bridge', 'sdk', 'unclassified'] as const)
const STUNDE = 3_600_000

let laeuft: Promise<string | null> | null = null


async function merken($: EngineInterface, neu: Engpass) {
  await $.store.set('engpass', neu)
  await update($, engpass, () => neu)
}

/** Antwortet null bei Erfolg, sonst den Grund. */
async function hole($: EngineInterface, seite: string): Promise<string | null> {
  const link = seite || (await $.store.get('cockpit'))
  if (typeof link !== 'string' || !link) return 'Es ist noch keine Cockpit-Seite hinterlegt. Einmal eingeben: /engpass <Link zur Notion-Seite>'
  // Der Servername wechselt je Rechner, der Werkzeugname bleibt.
  const name = (await $.tool.list()).map(t => t.name).find(n => /^mcp__.+__notion-fetch$/.test(n))
  if (!name) return 'Notion ist in dieser Sitzung nicht verbunden.'
  const server = name.slice('mcp__'.length, -'__notion-fetch'.length)
  const antwort = await $.mcp.call(server, 'notion-fetch', { id: link })
  const roh = antwort.content.map(b => ('text' in b && typeof b.text === 'string' ? b.text : '')).join('\n')
  if (antwort.isError) return 'Notion hat die Cockpit-Seite nicht geliefert.'
  const neu = liesCockpit(roh, await $.clock.now())
  if (!neu) return 'Auf der Cockpit-Seite steht kein Eintrag „ENGPASS“.'
  await merken($, neu)
  return null
}

function aktualisiere($: EngineInterface, seite: string): Promise<string | null> {
  laeuft ??= hole($, seite)
    .catch(() => 'Notion war nicht erreichbar.')
    .finally(() => {
      laeuft = null
    })
  return laeuft
}

async function beiBedarf($: EngineInterface, seite: string) {
  const e = await read($, engpass)
  if (e === null || (await $.clock.now()) - e.stand > STUNDE) await aktualisiere($, seite)
}

export const register: Register = (on, options) => {
  const seite = String(options.cockpit ?? '')
  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'engpass', description: 'Engpass zeigen, neu laden oder von Hand setzen', argumentHint: '[neu | Notion-Link | Text mit Datum]', immediate: true })
    const alt = (await $.store.get('engpass')) as Engpass | undefined
    if (alt) await update($, engpass, () => alt)
    // Connectoren verbinden sich oft erst nach dem Start.
    for (const ms of [3_000, 30_000, 120_000]) $.clock.after(ms, () => void beiBedarf($, seite).catch(() => undefined))
    $.clock.every(STUNDE, () => void aktualisiere($, seite))
    return next(e)
  })

  on('prompt.submit', async ($, e, next) => {
    if (options.torfrage === false || e.command || !VON_PERSON.has(e.origin.kind)) return next(e)
    const id = await $.session.id()
    if ((await read($, gefragt)) === id) return next(e)
    await update($, gefragt, () => id)
    return next({ ...e, context: [...(e.context ?? []), torfrage(await read($, engpass), await $.clock.now())] })
  })

  on('command.run', { command: 'engpass' }, async ($, e) => {
    const args = e.args.trim()
    await update($, aus, () => false)
    const jetzt = await $.clock.now()
    let hinweis: string | null = null
    if (/^https:\/\/\S*notion\.\S+$/.test(args)) {
      await $.store.set('cockpit', args)
      hinweis = await aktualisiere($, seite)
    } else if (args && args.toLowerCase() !== 'neu') {
      await merken($, { titel: kuerze(args, 120), fristen: datumAus(args, jetzt), jetzt: [], stand: jetzt, quelle: 'von Hand' })
      hinweis = 'Gilt, bis das Cockpit das nächste Mal gelesen wird.'
    } else {
      hinweis = await aktualisiere($, seite)
    }
    const s = await read($, engpass)
    if (s === null) return { text: `${hinweis ?? 'Kein Engpass bekannt.'} Von Hand setzen: /engpass Text mit Datum` }
    return {
      text: [
        `🚨 Engpass: ${s.titel}`,
        ...(s.fristen.length ? [fristText(s.fristen, jetzt)] : []),
        ...s.jetzt.map((t, i) => `${i + 1}. ${t}`),
        ...(hinweis ? [hinweis] : []),
      ].join('\n'),
    }
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const s = await read($, engpass)
    if (s === null || e.props.hasSurvey || (await read($, aus))) return next(e)
    const { Box, Button, Text } = $.ui.resolve(e)
    const jetzt = await $.clock.now()
    const frist = fristText(s.fristen, jetzt)
    return (
      <Box gap="sm">
        <Text>
          🚨 <Text bold>{kuerze(s.titel, 70)}</Text>
          {frist ? ` · ${frist}` : ''}
          {istAlt(s, jetzt) ? ' · Stand älter als eine Woche' : ''}
        </Text>
        <Button key="aus" label="Ausblenden" onPress={() => update($, aus, () => true)} />
      </Box>
    )
  })
}
