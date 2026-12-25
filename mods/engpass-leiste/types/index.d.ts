export type Engpass = {
  titel: string
  /** Fristen in Millisekunden, aufsteigend. */
  fristen: number[]
  jetzt: string[]
  /** Wann gelesen oder von Hand gesetzt. */
  stand: number
  quelle: 'Notion' | 'von Hand'
}

declare module 'claude-code' {
  interface PluginState {
    'engpass-leiste': { engpass: Shaped<Engpass | null>; aus: boolean; gefragt: string }
  }
}
