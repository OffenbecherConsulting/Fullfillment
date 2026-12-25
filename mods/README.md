# Vier Mods für Claude Code

Sie laufen in Claude Code (Terminal, Desktop-App, Cloud-Sitzungen), nicht in normalen Claude-Chats. Gebaut und getestet mit Claude Code 2.1.358.

| Mod | Was sie tut | Befehl |
| --- | --- | --- |
| **kosten-ampel** | Kostenzeile vor größeren Aufträgen, laufender Stand über dem Eingabefeld, Schlusssumme je Projekt. Bezahlte Bild-, Video- und Audioerzeugung ohne Schätzung hält sie einmal an. | `/kosten` |
| **modell-waechter** | Warnt bei Routinearbeit auf teurem Modell, bei vielen teuren Subagenten und bei schnellem Verbrauch (ab 10 $ in 10 Minuten). | – |
| **engpass-leiste** | Engpass und Frist fest über dem Eingabefeld, stündlich aus Notion. Torfrage beim ersten Auftrag jeder Sitzung. | `/engpass` |
| **entscheidungs-stapel** | Seitenfenster mit offenen Fragen aus allen Sitzungen dieses Rechners. Eine Antwort in der Sitzung räumt die Frage weg. | `/entscheidungen` |

## Installieren

Im Terminal (nicht im Chat):

```
claude plugin marketplace add 'https://github.com/OffenbecherConsulting/Fullfillment.git#claude/brave-mccarthy-lfbarf'
claude plugin install kosten-ampel@fokus-mods
claude plugin install modell-waechter@fokus-mods
claude plugin install engpass-leiste@fokus-mods
claude plugin install entscheidungs-stapel@fokus-mods
```

Liegt der Stand auf dem Standard-Branch, reicht `OffenbecherConsulting/Fullfillment` ohne Branch.

Danach einmal in Claude Code: `/engpass <Link zur Cockpit-Seite in Notion>`. Der Link bleibt auf dem Rechner und steht nicht in diesem Repo. Ohne Notion geht `/engpass Rechnungen raus bis 31.12.`

## Einstellen

Schwellen und Schalter (Gelb- und Rot-Grenze, Alarm, günstigeres Modell, Subagenten automatisch umstellen, Torfrage an oder aus) stehen je Mod unter `/plugin` in den Optionen.

## Grenzen

- Dollarwerte sind Schätzungen nach Listenpreis, nicht die Rechnung. Im Abo zählt das Nutzungslimit, das ab 50 % in der Leiste steht.
- Die Claude-Schätzung ist anfangs grob. Ab drei abgeschlossenen Aufträgen gleichen Umfangs nutzt sie deine eigenen Werte.
- Credits anderer Dienste zeigt die Leiste als geplant. Der tatsächliche Abzug steht beim Dienst.
- Verlauf und offene Fragen bleiben auf dem jeweiligen Rechner. Andere Rechner und Cloud-Sitzungen sieht der Stapel nicht.
- Der Modell-Wächter stellt einmal je Sitzung und teurem Modell eine kleine Anfrage an ein günstiges Modell.

## Prüfen

```
claude plugin validate mods/kosten-ampel
claude plugin test mods/kosten-ampel
```
