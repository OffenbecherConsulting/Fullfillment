import { atom, read, update } from 'claude-code'
import type { EngineInterface, PromptOrigin, Register } from 'claude-code'

import type { Warnung } from '../types'
import { FENSTER_MS, istEinfach, istTeuer, kurz, messe } from './regeln'
import type { Messung } from './regeln'

const warnung = atom({ plugin: 'modell-waechter', key: 'warnung' } as const, null, { shape: 'warnung-1' })
const geprueft = atom({ plugin: 'modell-waechter', key: 'geprueft' } as const, '')

const VON_PERSON: ReadonlySet<PromptOrigin['kind']> = new Set(['composer', 'bridge', 'sdk', 'unclassified'] as const)
const LABELS = ['einfache Routinearbeit', 'anspruchsvolle Arbeit', 'unklar'] as const

async function warnen($: EngineInterface, w: Warnung) {
  await update($, warnung, () => w)
  $.ui.toast(w.text, { timeoutMs: 9000 })
}

async function einordnen($: EngineInterface, auftrag: string, modell: string, ziel: string) {
  const art = await $.model.classify(auftrag.slice(0, 2000), LABELS)
  if (art !== LABELS[0]) return
  await warnen($, { text: `🐘 Das klingt nach Routinearbeit, läuft aber auf ${kurz(modell)}. ${kurz(ziel)} reicht dafür vermutlich.`, kannWechseln: true })
}

export const register: Register = (on, options) => {
  const alarmUsd = Number(options.alarm_usd ?? 10) || 10
  const agentenAb = Number(options.agenten_ab ?? 4) || 4
  const ziel = String(options.guenstiges_modell ?? 'sonnet')
  const auto = options.auto_umstellen === true

  let reihe: Messung[] = []
  let letzterAlarm = -Infinity
  let teureAgenten = 0

  on('prompt.submit', async ($, e, next) => {
    teureAgenten = 0
    const r = await next(e)
    if (r.drop !== undefined || e.command || !VON_PERSON.has(e.origin.kind) || e.text.trim().length < 20) return r

    const modell = await $.session.model()
    const marke = `${await $.session.id()}|${modell}`
    if (!istTeuer(modell) || (await read($, geprueft)) === marke) return r
    await update($, geprueft, () => marke)

    // Läuft nebenher über das kleine Modell und hält den Auftrag nicht auf.
    $.clock.after(1, () => void einordnen($, e.text, modell, ziel).catch(() => undefined))
    return r
  })

  on('agent.spawn', async ($, e, next) => {
    const einfach = istEinfach(e.subagentType, e.description)
    const umstellbar = e.model !== undefined ? istTeuer(e.model) : ['general-purpose', 'claude'].includes(e.subagentType) && istTeuer(e.parentModel)

    if (auto && einfach && umstellbar && e.subagentType !== 'fork') {
      const r = await next({ ...e, model: ziel })
      if (r.deny === undefined) $.ui.toast(`🐘 Subagent „${e.description}“ läuft auf ${kurz(ziel)} statt ${kurz(e.model ?? e.parentModel)}.`)
      return r
    }

    const r = await next(e)
    if (r.deny !== undefined || !istTeuer(r.model)) return r
    teureAgenten += 1
    if (teureAgenten === agentenAb) {
      await warnen($, { text: `🐘 Schon ${teureAgenten} Subagenten auf ${kurz(r.model)} in dieser Runde. Für einfache Teile reicht ${kurz(ziel)}.`, kannWechseln: false })
    } else if (einfach && teureAgenten < agentenAb) {
      await warnen($, { text: `🐘 Subagent „${e.description}“ macht einfache Arbeit auf ${kurz(r.model)}. ${kurz(ziel)} reicht vermutlich.`, kannWechseln: false })
    }
    return r
  })

  on('session.measure', async ($, e, next) => {
    if (e.cost) {
      const zeit = await $.clock.now()
      const neu = messe(reihe, { zeit, usd: e.cost.usd })
      reihe = neu.reihe
      if (neu.plus >= alarmUsd && zeit - letzterAlarm > FENSTER_MS) {
        letzterAlarm = zeit
        const modell = await $.session.model()
        const satz = `🚨 ${neu.plus.toFixed(2).replace('.', ',')} $ in den letzten 10 Minuten (Hauptmodell ${kurz(modell)}).`
        await warnen($, { text: satz, kannWechseln: istTeuer(modell) })
        void $.ui.notify(satz, { title: 'Modell-Wächter', key: 'alarm' }).catch(() => undefined)
      }
    }
    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const w = await read($, warnung)
    if (w === null || e.props.hasSurvey) return next(e)
    const { Box, Button, Text } = $.ui.resolve(e)
    return (
      <Box gap="sm">
        <Text color="warning">{w.text}</Text>
        {w.kannWechseln && (
          <Button
            key="wechseln"
            label={`Auf ${kurz(ziel)} wechseln`}
            onPress={async () => {
              // Nur ins Eingabefeld schreiben: Abschicken bleibt bei der Person.
              const { isFilled } = await $.prompt.fill({ text: `/model ${ziel}` })
              if (!isFilled) $.ui.toast(`Zum Wechseln eingeben: /model ${ziel}`)
              await update($, warnung, () => null)
            }}
          />
        )}
        <Button key="ok" label="OK" onPress={() => update($, warnung, () => null)} />
      </Box>
    )
  })
}
