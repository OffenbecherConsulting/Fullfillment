export type Offen = {
  /** Die Sitzung, in der die Frage steht. */
  id: string
  frage: string
  thema: string
  ordner: string
  pfad: string
  zeit: number
}

declare module 'claude-code' {
  interface PluginState {
    'entscheidungs-stapel': { liste: Shaped<Offen[]> }
  }
}
