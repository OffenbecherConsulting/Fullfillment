export type Warnung = { text: string; kannWechseln: boolean }

declare module 'claude-code' {
  interface PluginState {
    'modell-waechter': { warnung: Shaped<Warnung | null>; geprueft: string }
  }
}
