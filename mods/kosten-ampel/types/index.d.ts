export type Spanne = { min: number; max: number }

export type Posten = {
  dienst: string
  was: string
  min: number
  max: number
  /** "Credits", "Zeichen" oder "$" */
  einheit: string
}

export type Auftrag = {
  id: string
  titel: string
  projekt: string
  umfang: 'klein' | 'mittel' | 'gross'
  claude: Spanne | null
  /** Worauf die Claude-Spanne beruht: eigene Aufträge oder eine grobe Annahme. */
  basis: string
  posten: Posten[]
  ampel: '🟢' | '🟡' | '🔴'
  laeufeProMonat: number
  bezahlteAufrufe: number
  istUsd: number
  istAufrufe: number
  zeit: number
  fertig: boolean
}

export type Stand = {
  usd: number
  limits: { name: string; prozent: number }[]
  auftrag: Auftrag | null
}

declare module 'claude-code' {
  interface PluginState {
    'kosten-ampel': { stand: Shaped<Stand>; aus: boolean }
  }
}
