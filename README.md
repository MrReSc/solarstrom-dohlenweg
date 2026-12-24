# Solarstrom am Dohlenweg

Rechner für eine Gemeinschaft zum Eigenverbrauch am Dohlenweg. Er schätzt, wie viel Solarstrom zwischen den Häusern geteilt werden kann, zu welchem Preis sich das für alle lohnt und was jedes Haus dabei gewinnt oder bezahlt.

Die Seite ist rein statisch und läuft ohne Server im Browser. Eingaben werden nur lokal im Browser gespeichert und lassen sich als JSON exportieren und wieder importieren.

Die Anlagengrössen stammen aus dem öffentlichen Register der Elektrizitätsproduktionsanlagen des Bundes. Die übrigen vorausgefüllten Werte sind Schätzungen. Wärmepumpen sind von aussen erkennbar, die Verbräuche sind grob angenommen und sollten durch die eigenen Werte ersetzt werden.

Die Schrift Inter liegt im Ordner `fonts` und steht unter der SIL Open Font License 1.1. Beim Aufruf der Seite entsteht dadurch keine Verbindung zu einem fremden Server.

## Lokal starten

```sh
python3 -m http.server
```

Danach http://localhost:8000 öffnen.

## Tests

```sh
node --test
```
