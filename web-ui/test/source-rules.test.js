// Prueft den Quelltext der Seite auf Aufrufe, die fremden Text gefaehrlich machen koennten
// (docs/spec-chat-oberflaeche.md, Abschnitt 3.4). Gelesen werden alle Dateien in public/js und index.html.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const JS_FOLDER = new URL('../public/js/', import.meta.url);
const INDEX_HTML = new URL('../public/index.html', import.meta.url);

// Diese Zeichenfolgen duerfen im JavaScript der Seite nirgends vorkommen.
const FORBIDDEN_IN_JAVASCRIPT = ['innerHTML', 'outerHTML', 'insertAdjacentHTML', 'document.write', 'eval(', 'new Function'];

// Liest alle .js-Dateien in public/js und gibt eine Liste aus { name, text } zurueck.
function readJavaScriptFiles() {
  const fileNames = fs.readdirSync(JS_FOLDER);
  const files = [];
  for (let i = 0; i < fileNames.length; i++) {
    const fileName = fileNames[i];
    if (fileName.endsWith('.js')) {
      const text = fs.readFileSync(new URL(fileName, JS_FOLDER), 'utf-8');
      files.push({ name: fileName, text: text });
    }
  }
  return files;
}

// Es gibt Dateien zu pruefen (sonst waere der Test leer und wuerde nichts beweisen).
test('Quelltext: public/js enthaelt Dateien', function () {
  const files = readJavaScriptFiles();
  assert.ok(files.length >= 5, 'zu wenige Dateien gefunden: ' + files.length);
});

// Keine der gefaehrlichen Zeichenfolgen kommt in einer Datei vor.
test('Quelltext: keine gefaehrlichen Aufrufe in public/js', function () {
  const files = readJavaScriptFiles();
  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    for (let j = 0; j < FORBIDDEN_IN_JAVASCRIPT.length; j++) {
      const forbidden = FORBIDDEN_IN_JAVASCRIPT[j];
      assert.equal(file.text.includes(forbidden), false, file.name + ' enthaelt "' + forbidden + '"');
    }
  }
});

// Im HTML steht kein style="..." und kein Inline-Skript.
test('Quelltext: index.html hat kein style-Attribut und kein Inline-Skript', function () {
  const html = fs.readFileSync(INDEX_HTML, 'utf-8');
  assert.equal(/\sstyle\s*=/i.test(html), false, 'style-Attribut gefunden');
  const inlineScript = /<script(?![^>]*\ssrc=)[^>]*>/i.test(html);
  assert.equal(inlineScript, false, 'Skript ohne src gefunden');
});
