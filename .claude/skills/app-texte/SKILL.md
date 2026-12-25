---
name: app-texte
description: Sichtbare Texte des Solarstrom-Rechners schreiben, überarbeiten oder prüfen. Verwenden bei Beschriftungen, Hinweisen, Meldungen, Dialogen, Erklärungen, Formeln und Texten für Screenreader, auch wenn neuer Code nebenbei einen solchen Text einführt oder ändert.
---

# Texte der App

Leserinnen und Leser sind Nachbarn am Dohlenweg ohne Fachwissen über Strom. Sie wollen wissen, ob sich die Teilnahme für ihr Haus lohnt. Wer die Rechnung nachvollziehen will, öffnet «Berechnung im Detail».

Wenn sich Ziele widersprechen, gilt diese Reihenfolge: fachlich korrekt, verständlich, einheitlich, kurz. Eine Kürzung darf deshalb keine Bedingung und keine Einschränkung streichen.

## Wo die Texte stehen

Feste Texte stehen in `index.html`. Meldungen, Dialoge und Beschriftungen für Screenreader (`aria-label`, `title`) stehen in `app.js`, der Rechenweg mit den Formeln in `explanation.js` und die Fehler beim Import in `settlement-calculator.js`. Einige Tests prüfen den Wortlaut.

## Vorgehen

1. [glossar.md](glossar.md) lesen.
2. Alle betroffenen Texte im Zusammenhang lesen, auch jene für Screenreader. Derselbe Zustand hat oft an mehreren Stellen einen Text.
3. Jede fachliche Aussage an der Stelle im Code prüfen, die sie beschreibt. Massgebend ist, was gerechnet oder ersetzt wird. Weicht der Text ab, wird der Text korrigiert. Sieht der Code falsch aus, wird das gemeldet und nicht still geändert.
4. Texte nach den Regeln unten überarbeiten. Was schon gut ist, bleibt unverändert.
5. Mit `grep` nach den Wörtern der Spalte «Nicht verwenden» im Glossar suchen.
6. `node --test` ausführen. Tests nur anpassen, wenn sie einen bewusst geänderten Wortlaut prüfen.
7. Längere Beschriftungen im Browser bei 1280 und 375 Pixel Breite ansehen.
8. Fachliche Korrekturen in der Antwort einzeln nennen, sprachliche nur zusammenfassen. Behauptungen, die sich nicht am Code belegen lassen, als offen melden.

## Regeln

Ein Begriff steht für eine Sache, und eine Sache hat einen Begriff. Abwechslung ist kein Ziel. Text, Formel, Tabelle und Meldung verwenden dasselbe Wort. Fehlt ein Begriff im Glossar, wird er dort zuerst ergänzt.

Ein Satz enthält einen Gedanken. Fachbegriffe werden bei der ersten Verwendung im Rechenweg kurz erklärt und danach nicht mehr. Verben sind besser als Substantive auf -ung, und es soll klar sein, wer etwas tut. Bezüge wie «dieser» oder «davon» müssen eindeutig sein.

Ein Text entfällt, wenn die Oberfläche dasselbe schon zeigt. Er bleibt, wenn sonst eine falsche Eingabe oder eine falsche Deutung droht.

Knöpfe nennen die Handlung. Eine Fehlermeldung sagt, was nicht stimmt, und wenn möglich, was zu tun ist. Ein Dialog nennt alles, was ersetzt oder gelöscht wird. Geschätzte Werte werden nicht als gemessen oder sicher dargestellt.

Die App spricht die Leute mit Du an und verwendet den Imperativ ohne «bitte».

## Schreibweise

Es gilt die Schweizer Rechtschreibung mit ss und mit Anführungszeichen «so». Zahlen stehen im Format 1’234.50, vor Einheiten und Prozentzeichen steht ein Abstand. Preise stehen in Rp./kWh, Beträge als CHF 12.50. Im Fliesstext stehen keine Emojis, Semikolons, Gedankenstriche und keine Hervorhebungen. In Formeln sind Rechenzeichen wie − und × erlaubt.
