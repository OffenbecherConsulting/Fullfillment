import type { Auftrag, Posten, Spanne } from '../types'

export type Buch = {
  ordner: string
  letzte: number
  summe: number
  nachProjekt: Record<string, number>
  zeit: number
}

/** Bezahlte Werkzeuge, erkannt am Namen hinter dem Server (der Servername wechselt je Rechner). */
export const BEZAHLT =
  /__(generate_(image|video|audio|3d)(_batch)?|execute_preset|upscale_(image|video)|motion_control|outpaint_image|reframe|voice_change|ads_studio_generate|gpu_(generate|rent|job_start)|creative_(generate_(image|video|speech)|generate_in_flow|edit_image|design_voice|run_flow_nodes|run_app)|elevenlabs_convert_text_to_speech)$/

export const zahl = (x: unknown): number | null => {
  const n = typeof x === 'string' ? Number(x.replace(',', '.')) : x
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : null
}

export const komma = (n: number): string =>
  n.toFixed(n >= 100 ? 0 : 2).replace('.', ',')

export const rund = (n: number): string =>
  String(Math.round(n * 10) / 10).replace('.', ',')

export const spanneText = (s: Spanne, f: (n: number) => string): string =>
  f(s.min) === f(s.max) ? f(s.max) : `${f(s.min)}–${f(s.max)}`

/** Nur eine Preisabfrage, kein Auftrag: kostet nichts. */
export const istPreisabfrage = (e: Record<string, unknown>): boolean => {
  const p = e.params as Record<string, unknown> | undefined
  return e.estimate_only === true || e.get_cost === true || p?.get_cost === true
}

export const stueck = (e: Record<string, unknown>): number => {
  for (const wert of Object.values(e)) {
    if (Array.isArray(wert) && wert.length > 0 && typeof wert[0] === 'object') {
      return wert.length
    }
  }
  const p = e.params as Record<string, unknown> | undefined
  return Math.max(1, zahl(p?.count ?? e.count ?? e.generations_count) ?? 1)
}

/** Aus mindestens drei eigenen Aufträgen gleichen Umfangs: die mittlere Spanne. */
export const erfahrung = (alle: Auftrag[], umfang: string): (Spanne & { n: number }) | null => {
  const werte = alle
    .filter(a => a.fertig && a.umfang === umfang && a.istUsd > 0)
    .map(a => a.istUsd)
    .sort((a, b) => a - b)
  if (werte.length < 3) return null
  const q = (p: number) => werte[Math.round((werte.length - 1) * p)] ?? 0
  return { min: q(0.2), max: q(0.8), n: werte.length }
}

export type Grenzen = { gelbUsd: number; rotUsd: number; gelbCr: number; rotCr: number }

export const ampel = (claude: Spanne | null, posten: Posten[], laeufe: number, g: Grenzen): Auftrag['ampel'] => {
  const mal = Math.max(1, laeufe)
  let usd = (claude?.max ?? 0) * mal
  let credits = 0
  for (const p of posten) {
    if (/\$|usd|dollar|eur|€/i.test(p.einheit)) usd += p.max * mal
    else if (/credit/i.test(p.einheit)) credits += p.max * mal
  }
  if (usd >= g.rotUsd || credits >= g.rotCr) return '🔴'
  if (usd >= g.gelbUsd || credits >= g.gelbCr) return '🟡'
  return '🟢'
}

export const zeile = (a: Auftrag): string => {
  const teile = a.posten.map(p => `${spanneText(p, rund)} ${p.einheit} (${p.dienst}: ${p.was})`)
  if (a.claude) teile.push(`Claude ca. ${spanneText(a.claude, komma)} $ (${a.basis})`)
  else teile.push(`Claude: ${a.basis}`)
  const kopf = `💶 **${a.titel}** ${a.ampel} ${teile.join(' · ')}`
  if (a.laeufeProMonat <= 1) return kopf
  const monat = [
    ...a.posten.map(p => `${spanneText({ min: p.min * a.laeufeProMonat, max: p.max * a.laeufeProMonat }, rund)} ${p.einheit}`),
    ...(a.claude ? [`Claude ${spanneText({ min: a.claude.min * a.laeufeProMonat, max: a.claude.max * a.laeufeProMonat }, komma)} $`] : []),
  ]
  return `${kopf} · pro Monat bei ${a.laeufeProMonat} Läufen: ${monat.join(' + ')}`
}

export const projektSumme = (buecher: Buch[], projekt: string): number =>
  buecher.reduce((summe, b) => summe + (b.nachProjekt[projekt] ?? 0), 0)

export const schluss = (a: Auftrag, gesamt: number): string =>
  `💶 **${a.titel}** fertig: Claude ${komma(a.istUsd)} $${a.claude ? ` (geschätzt ${spanneText(a.claude, komma)} $)` : ''}` +
  (a.istAufrufe ? ` · ${a.istAufrufe} bezahlte Erzeugungen` : '') +
  ` · Projekt „${a.projekt}“ gesamt ${komma(gesamt)} $`

/** Bucht nur den Zuwachs. Fällt der Zähler (Neustart), zählt er wieder von null. */
export const buche = (buch: Buch, usd: number, projekt: string, jetzt: number): { buch: Buch; plus: number } => {
  const plus = usd >= buch.letzte ? usd - buch.letzte : usd
  return {
    plus,
    buch: {
      ...buch,
      letzte: usd,
      summe: buch.summe + plus,
      nachProjekt: { ...buch.nachProjekt, [projekt]: (buch.nachProjekt[projekt] ?? 0) + plus },
      zeit: jetzt,
    },
  }
}

export const bericht = (buecher: Buch[], auftraege: Auftrag[], jetzt: number): string => {
  const ab = jetzt - 30 * 864e5
  const summen = new Map<string, number>()
  for (const b of buecher) {
    if (b.zeit < ab) continue
    for (const [p, usd] of Object.entries(b.nachProjekt)) summen.set(p, (summen.get(p) ?? 0) + usd)
  }
  const reihen = [...summen].filter(([, usd]) => usd >= 0.005).sort((a, b) => b[1] - a[1])
  const fertig = auftraege.filter(a => a.fertig && a.claude && a.istUsd > 0)
  const treffer = fertig.filter(a => a.claude && a.istUsd <= a.claude.max * 1.1).length
  return [
    'Claude-Verbrauch je Projekt (Sitzungen der letzten 30 Tage, dieser Rechner):',
    ...(reihen.length ? reihen.slice(0, 15).map(([p, usd]) => `- ${p}: ${komma(usd)} $`) : ['- noch nichts erfasst']),
    '',
    'Letzte Aufträge (geschätzt → tatsächlich):',
    ...(auftraege.length
      ? [...auftraege].sort((a, b) => b.zeit - a.zeit).slice(0, 8).map(a =>
          `- ${a.ampel} ${a.titel}: ${a.claude ? `${spanneText(a.claude, komma)} $` : 'ohne Dollarwert'} → ${komma(a.istUsd)} $` +
          (a.posten.length ? `, geplant ${a.posten.map(p => `${spanneText(p, rund)} ${p.einheit}`).join(' + ')}` : ''))
      : ['- noch keine Schätzung']),
    ...(fertig.length ? ['', `Im Rahmen geblieben: ${treffer} von ${fertig.length}.`] : []),
    '',
    'Dollarwerte sind Schätzungen nach Listenpreis, nicht deine Rechnung. Im Abo zählt das Nutzungslimit.',
  ].join('\n')
}
