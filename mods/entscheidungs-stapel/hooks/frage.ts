export const einzeilig = (s: string, laenge: number): string => {
  const t = s.replace(/\s+/g, ' ').trim()
  return t.length <= laenge ? t : `${t.slice(0, laenge - 1).trimEnd()}…`
}

/** Die letzte Frage im Schlussteil einer Antwort. Fragen mitten im Text zählen nicht. */
export const offeneFrage = (antwort: string): string | null => {
  const absaetze = antwort
    .replace(/```[\s\S]*?(```|$)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .split(/\n+/)
    .map(z => z.replace(/^[\s>#*\-\d.)]+/, '').replace(/[*_`]/g, '').trim())
    .filter(Boolean)
  for (const absatz of absaetze.slice(-3).reverse()) {
    // Punkte in Zahlen, Daten und Abkürzungen trennen keine Sätze.
    const saetze = absatz.split(/(?<=[?!])\s+|(?<=[a-zäöüß)“"]{3}\.)\s+/)
    const frage = saetze.reverse().find(s => /\?["“”)]*$/.test(s.trim()))
    if (frage) return einzeilig(frage, 280)
  }
  return null
}

export const alter = (ms: number): string => {
  const min = Math.floor(ms / 60_000)
  if (min < 1) return 'gerade eben'
  if (min < 60) return `vor ${min} Min.`
  const std = Math.floor(min / 60)
  if (std < 24) return `vor ${std} Std.`
  const tage = Math.floor(std / 24)
  return tage === 1 ? 'vor 1 Tag' : `vor ${tage} Tagen`
}

export const fortsetzen = (o: { id: string; pfad: string }): string => `cd '${o.pfad.replace(/'/g, `'\\''`)}' && claude --resume ${o.id}`
