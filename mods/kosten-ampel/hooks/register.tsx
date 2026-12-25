import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Auftrag, Posten, Stand } from '../types'
import { BEZAHLT, ampel, bericht, buche, erfahrung, istPreisabfrage, komma, projektSumme, rund, schluss, spanneText, stueck, zahl, zeile } from './rechnen'
import type { Buch } from './rechnen'

const LEER: Stand = { usd: 0, limits: [], auftrag: null }
const stand = atom({ plugin: 'kosten-ampel', key: 'stand' } as const, LEER, { shape: 'stand-1' })
const aus = atom({ plugin: 'kosten-ampel', key: 'aus' } as const, false)

const WERKZEUG = 'mcp__kosten-ampel__kosten_schaetzung'

const ANWEISUNG = `# Kosten-Ampel
Vor jedem größeren Auftrag schätzt du die Kosten mit dem Werkzeug kosten_schaetzung (${WERKZEUG}) und schreibst die Zeile, die es zurückgibt, unverändert an den Anfang deiner Antwort. Das gilt für: Bild-, Video-, Stimm- oder Musikerzeugung, Massenläufe (ab etwa 50 Datensätzen oder Abrufen, auch Apify und andere bezahlte APIs), mehrere Subagenten, mehrstündige Projekte und jeden wiederkehrenden Ablauf (dann mit laeufe_pro_monat). Es gilt auch, wenn die Person ein Projekt oder einen Ablauf erst plant.
Ist der Auftrag erledigt, rufst du das Werkzeug noch einmal mit fertig: true auf und schreibst die Schlusszeile ans Ende deiner Antwort.
Nicht schätzen bei Kurzfragen, kleinen Änderungen und normalen Antworten.
Preise für Credits fragst du vorher beim Dienst ab (zum Beispiel estimate_video_cost, estimate_image_cost, estimate_audio_cost oder estimate_only). Erfinde keine Preise: Ist einer nicht abfragbar, sag es im Feld "was". Nenne eine günstigere Variante, wenn es eine sinnvolle gibt.`

const grenzeAus = (options: Readonly<Record<string, unknown>>, name: string, sonst: number) => zahl(options[name]) ?? sonst

const text = (x: unknown, sonst: string, laenge = 80) =>
  typeof x === 'string' && x.trim() ? x.trim().replace(/\s+/g, ' ').slice(0, laenge) : sonst

let kette: Promise<unknown> = Promise.resolve()
let abgelehntUm = 0

async function ordnerName($: EngineInterface) {
  return (await $.session.root()).split(/[\\/]/).filter(Boolean).pop() ?? 'Ohne Ordner'
}

async function alle<T>($: EngineInterface, vorne: string): Promise<T[]> {
  const keys = (await $.store.keys()).filter(k => k.startsWith(vorne))
  return (await Promise.all(keys.map(k => $.store.get(k)))).filter(Boolean) as T[]
}

// Alle Buchungen laufen nacheinander, sonst zählt derselbe Zuwachs doppelt.
function buchen($: EngineInterface, usd: number | undefined, limits: Stand['limits'] | null) {
  const lauf = kette.then(async () => {
    const jetzt = await $.clock.now()
    let plus = 0
    const { auftrag } = await read($, stand)
    if (usd !== undefined) {
      const key = `s:${await $.session.id()}`
      const ordner = await ordnerName($)
      const alt = ((await $.store.get(key)) as Buch | undefined) ?? { ordner, letzte: 0, summe: 0, nachProjekt: {}, zeit: jetzt }
      const neu = buche(alt, usd, auftrag?.projekt ?? ordner, jetzt)
      plus = neu.plus
      if (plus > 0) await $.store.set(key, neu.buch)
    }
    await update($, stand, s => ({
      usd: usd ?? s.usd,
      limits: limits ?? s.limits,
      auftrag: s.auftrag && plus > 0 ? { ...s.auftrag, istUsd: s.auftrag.istUsd + plus } : s.auftrag,
    }))
    const jetztStand = await read($, stand)
    if (plus > 0 && jetztStand.auftrag) await $.store.set(`a:${jetztStand.auftrag.id}`, jetztStand.auftrag)
  })
  kette = lauf.catch(() => undefined)
  return lauf
}

export const register: Register = (on, options) => {
  const g = {
    gelbUsd: grenzeAus(options, 'gelb_usd', 5),
    rotUsd: grenzeAus(options, 'rot_usd', 20),
    gelbCr: grenzeAus(options, 'gelb_credits', 50),
    rotCr: grenzeAus(options, 'rot_credits', 200),
  }
  const leisteAb = grenzeAus(options, 'leiste_ab_usd', 2)

  on('session.start', async ($, e, next) => {
    await $.tool.register({
      name: 'kosten_schaetzung',
      title: 'Kostenschätzung',
      description:
        'Hält vor einem größeren Auftrag die geschätzten Kosten fest und gibt die fertige Ampel-Zeile für die Antwort zurück. Vor Bild-, Video-, Stimm- und Musikerzeugung, Massenläufen, mehreren Subagenten, größeren Projekten und wiederkehrenden Abläufen aufrufen. Startet nichts und kostet nichts.',
      isDeferred: false,
      isReadOnly: true,
      inputSchema: {
        type: 'object',
        properties: {
          fertig: { type: 'boolean', description: 'true, wenn der zuletzt geschätzte Auftrag erledigt ist. Schließt ihn ab und gibt die Schlusszeile zurück. Weitere Angaben sind dann nicht nötig' },
          titel: { type: 'string', description: 'Kurzer Name des Auftrags, höchstens 6 Wörter' },
          projekt: { type: 'string', description: 'Projekt oder Kunde, dem die Kosten zugeordnet werden, über Aufträge hinweg gleich geschrieben. Ohne Angabe: Name des Ordners' },
          umfang: { type: 'string', enum: ['klein', 'mittel', 'gross'], description: 'Arbeit für Claude selbst: klein = wenige Schritte, mittel = etwa eine Stunde, gross = viele Dateien, Subagenten oder mehrere Stunden' },
          claude_usd_min: { type: 'number', description: 'Grobe Untergrenze des Claude-Verbrauchs in US-Dollar. Wird durch Erfahrungswerte ersetzt, sobald es genug gibt' },
          claude_usd_max: { type: 'number', description: 'Grobe Obergrenze des Claude-Verbrauchs in US-Dollar' },
          posten: {
            type: 'array',
            description: 'Kosten bei anderen Diensten, je Dienst ein Eintrag, mit abgefragten Preisen',
            items: {
              type: 'object',
              required: ['dienst', 'was', 'max', 'einheit'],
              properties: {
                dienst: { type: 'string' },
                was: { type: 'string', description: 'Menge und Modell, z. B. "10 Clips, Kling 3.0 Turbo"' },
                min: { type: 'number' },
                max: { type: 'number' },
                einheit: { type: 'string', enum: ['Credits', 'Zeichen', '$', '€'] },
              },
            },
          },
          bezahlte_aufrufe: { type: 'number', description: 'Geplante Zahl erzeugter Bilder, Clips oder Tonspuren insgesamt' },
          laeufe_pro_monat: { type: 'number', description: 'Nur bei wiederkehrenden Abläufen' },
        },
      },
    })
    await $.command.register({ name: 'kosten', description: 'Kosten je Projekt und letzte Schätzungen zeigen', immediate: true })
    return next(e)
  })

  on('prompt.compose', async ($, e, next) => {
    const r = await next(e)
    return { sections: [...r.sections, { id: 'kosten-ampel:regel', text: ANWEISUNG, scope: 'session' as const }] }
  })

  on('tool.call', { tool: WERKZEUG }, async ($, e) => {
    const ein = e as unknown as Record<string, unknown>
    const jetzt = await $.clock.now()
    // Bisherigen Verbrauch noch dem vorigen Auftrag zuschreiben.
    await buchen($, (await $.session.usage()).cost?.usd, null)

    if (ein.fertig === true) {
      const { auftrag: a } = await read($, stand)
      if (a === null) return { result: 'Es läuft kein geschätzter Auftrag. Nichts zu zeigen.' }
      await $.store.set(`a:${a.id}`, { ...a, fertig: true })
      await update($, stand, s => ({ ...s, auftrag: null }))
      return { result: schluss(a, projektSumme(await alle<Buch>($, 's:'), a.projekt)) }
    }

    const umfang = ein.umfang === 'klein' || ein.umfang === 'gross' ? ein.umfang : 'mittel'
    const posten: Posten[] = (Array.isArray(ein.posten) ? ein.posten : []).flatMap((p: Record<string, unknown>) => {
      const max = zahl(p?.max)
      if (max === null) return []
      return [{ dienst: text(p.dienst, 'Dienst', 40), was: text(p.was, 'ohne Angabe'), min: Math.min(zahl(p.min) ?? max, max), max, einheit: text(p.einheit, 'Credits', 12) }]
    })
    const eigene = erfahrung(await alle<Auftrag>($, 'a:'), umfang)
    const max = zahl(ein.claude_usd_max)
    const grob = max === null ? null : { min: Math.min(zahl(ein.claude_usd_min) ?? max, max), max }
    const claude = eigene ? { min: eigene.min, max: eigene.max } : grob
    const laeufe = zahl(ein.laeufe_pro_monat) ?? 0
    const auftrag: Auftrag = {
      id: `${jetzt}-${Math.random().toString(36).slice(2, 7)}`,
      titel: text(ein.titel, 'Auftrag', 60),
      projekt: text(ein.projekt, await ordnerName($), 60),
      umfang,
      claude,
      basis: eigene ? `aus ${eigene.n} eigenen Aufträgen` : grob ? 'grobe Annahme' : 'noch keine Erfahrungswerte',
      posten,
      ampel: ampel(claude, posten, laeufe, g),
      laeufeProMonat: laeufe,
      bezahlteAufrufe: zahl(ein.bezahlte_aufrufe) ?? 0,
      istUsd: 0,
      istAufrufe: 0,
      zeit: jetzt,
      fertig: false,
    }
    await $.store.set(`a:${auftrag.id}`, auftrag)
    await update($, stand, s => ({ ...s, auftrag }))
    await update($, aus, () => false)

    const danach =
      auftrag.ampel === '🔴'
        ? 'Rot: Zeig die Zeile und eine günstigere Variante, frag nach dem Go und starte erst nach der Zusage. In einem geplanten Lauf ohne anwesende Person gilt die Zusage aus dem Auftrag.'
        : 'Zeig die Zeile und mach weiter wie beauftragt.'
    return { result: `${zeile(auftrag)}\n\n${danach}` }
  })

  // Bezahlte Erzeugung ohne Schätzung: einmal zurückweisen, damit sie nachgeholt wird.
  on('tool.call', async ($, e, next) => {
    const ein = e as unknown as Record<string, unknown>
    if (!BEZAHLT.test(String(e.tool)) || istPreisabfrage(ein)) return next(e)

    const { auftrag } = await read($, stand)
    const n = stueck(ein)
    const drueber = auftrag !== null && auftrag.bezahlteAufrufe > 0 && auftrag.istAufrufe + n > Math.ceil(auftrag.bezahlteAufrufe * 1.5)
    const fehlt = auftrag === null || (auftrag.posten.length === 0 && auftrag.bezahlteAufrufe === 0)
    if (fehlt || drueber) {
      const jetzt = await $.clock.now()
      // Parallele Aufrufe derselben Runde gemeinsam abweisen, einen späteren zweiten Versuch durchlassen.
      if (abgelehntUm === 0 || jetzt - abgelehntUm < 3000) {
        if (abgelehntUm === 0) abgelehntUm = jetzt
        return {
          deny: drueber
            ? `Kosten-Ampel: Geplant waren ${auftrag?.bezahlteAufrufe} Erzeugungen, das hier geht deutlich darüber. Schätz mit ${WERKZEUG} neu und zeig der Person die Zeile, dann wiederhol den Aufruf.`
            : `Kosten-Ampel: Für diese bezahlte Erzeugung fehlt die Schätzung. Frag den Preis ab, ruf ${WERKZEUG} auf und zeig der Person die Zeile, dann wiederhol den Aufruf.`,
        }
      }
    }
    const r = await next(e)
    if (r.deny === undefined && r.isError !== true) {
      await update($, stand, s => (s.auftrag ? { ...s, auftrag: { ...s.auftrag, istAufrufe: s.auftrag.istAufrufe + n } } : s))
    }
    return r
  })

  on('prompt.submit', ($, e, next) => {
    abgelehntUm = 0
    return next(e)
  })

  on('session.measure', async ($, e, next) => {
    const limits = e.rateLimits.map(l => ({
      name: l.kind === 'five_hour' ? '5-Std-Limit' : l.kind === 'seven_day' ? 'Wochenlimit' : 'Ausgabenlimit',
      prozent: Math.round(l.percentUsed),
    }))
    await buchen($, e.cost?.usd, limits)
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    const r = await next(e)
    if (e.agentId === undefined) {
      await buchen($, (await $.session.usage()).cost?.usd, null)
      const { auftrag: a } = await read($, stand)
      if (a?.claude && a.istUsd > a.claude.max * 1.1) {
        $.ui.toast(`💶 „${a.titel}“ liegt bei ${komma(a.istUsd)} $ und damit über der Schätzung (${spanneText(a.claude, komma)} $).`, { timeoutMs: 9000 })
      }
    }
    return r
  })

  // Nach /clear beginnt eine neue Sitzung: Der alte Auftrag gehört nicht dazu.
  on('session.end', async ($, e, next) => {
    if (e.reason === 'clear') await update($, stand, () => LEER)
    return next(e)
  })

  on('command.run', { command: 'kosten' }, async $ => {
    await buchen($, (await $.session.usage()).cost?.usd, null)
    await update($, aus, () => false)
    return { text: bericht(await alle<Buch>($, 's:'), await alle<Auftrag>($, 'a:'), await $.clock.now()) }
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const s = await read($, stand)
    const a = s.auftrag
    if ((await read($, aus)) || e.props.hasSurvey || (a === null && s.usd < leisteAb)) return next(e)

    const { Box, Button, Text } = $.ui.resolve(e)
    const teile: string[] = []
    if (a) {
      teile.push(`${a.ampel} ${a.titel}: ${komma(a.istUsd)} $${a.claude ? ` von ca. ${spanneText(a.claude, komma)} $` : ''}`)
      if (a.posten.length) teile.push(`geplant ${a.posten.map(p => `${spanneText(p, rund)} ${p.einheit}`).join(' + ')}`)
      if (a.istAufrufe) teile.push(`${a.istAufrufe}${a.bezahlteAufrufe ? ` von ${a.bezahlteAufrufe}` : ''} erzeugt`)
    }
    teile.push(`Sitzung ${komma(s.usd)} $`)
    for (const l of s.limits) if (l.prozent >= 50) teile.push(`${l.name} ${l.prozent} %`)

    return (
      <Box gap="sm">
        <Text dimColor>💶 {teile.join(' · ')}</Text>
        <Button key="aus" label="Ausblenden" onPress={() => update($, aus, () => true)} />
      </Box>
    )
  })
}
