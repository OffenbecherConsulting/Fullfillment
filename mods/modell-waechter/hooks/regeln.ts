export type Messung = { zeit: number; usd: number }

export const FENSTER_MS = 10 * 60_000

export const istTeuer = (modell: string | undefined): boolean => /opus|fable|mythos/i.test(modell ?? '')

export const kurz = (modell: string): string => /(opus|fable|mythos|sonnet|haiku)/i.exec(modell)?.[1]?.replace(/^./, c => c.toUpperCase()) ?? modell

const EINFACH = /\b(such\w*|find\w*|list\w*|zähl\w*|extrah\w*|formatier\w*|umbenenn\w*|les\w*|lies|abruf\w*|sammel\w*|zusammenfass\w*|übersetz\w*|search|find|list|count|extract|format|rename|read|fetch|collect|summari[sz]e|translate|grep|lookup)\b/i
const SCHWER = /\b(architek\w*|konzept\w*|strategie\w*|entwurf\w*|entwerf\w*|debug\w*|review\w*|prüf\w*|sicherheit\w*|security|refactor\w*|design\w*|implement\w*|bau\w*|build|plan\w*|analy\w*)\b/i

export const istEinfach = (typ: string, beschreibung: string): boolean =>
  typ === 'Explore' || (EINFACH.test(beschreibung) && !SCHWER.test(beschreibung))

/** Zuwachs innerhalb des Fensters; ein gefallener Zähler beginnt von vorn. */
export const messe = (alt: Messung[], neu: Messung): { reihe: Messung[]; plus: number } => {
  const letzte = alt[alt.length - 1]
  if (letzte && neu.usd < letzte.usd) return { reihe: [neu], plus: 0 }
  const reihe = [...alt.filter(m => neu.zeit - m.zeit <= FENSTER_MS), neu]
  return { reihe, plus: neu.usd - (reihe[0]?.usd ?? neu.usd) }
}
