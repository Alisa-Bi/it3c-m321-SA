// Prueft die Regeln aus CLAUDE.md fuer den Quelltext in public/js (S8): jede Datei beginnt mit einem Kommentar,
// ueber jeder Funktion und jeder Methode steht ein Kommentar, und es kommen keine verbotenen Aufrufe vor.
// Die Fehlermeldung nennt Datei und Zeile.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const JS_FOLDER = new URL('../public/js/', import.meta.url);

// Aufrufe, die im Quelltext nicht vorkommen duerfen (eine Zeile pro Ergebnis, einfache Schleifen statt Ketten).
const FORBIDDEN_CALLS = ['.map(', '.filter(', '.reduce(', '.forEach(', '.flatMap(', '.some(', '.every('];

// Woerter, nach denen ein Block in Klammern folgt, die aber keine Methoden sind.
const NOT_METHOD_NAMES = ['if', 'for', 'while', 'switch', 'catch', 'function', 'return'];

// Liest alle .js-Dateien in public/js und gibt eine Liste aus { name, lines } zurueck.
function readJavaScriptFiles() {
  const fileNames = fs.readdirSync(JS_FOLDER);
  const files = [];
  for (let i = 0; i < fileNames.length; i++) {
    const fileName = fileNames[i];
    if (fileName.endsWith('.js')) {
      const text = fs.readFileSync(new URL(fileName, JS_FOLDER), 'utf-8');
      files.push({ name: fileName, lines: text.split('\n') });
    }
  }
  return files;
}

// Ist die Zeile eine Kommentarzeile (// ..., Anfang oder Ende eines Blocks, oder eine Zeile darin)?
function isCommentLine(line) {
  const trimmed = line.trim();
  const startsLineComment = trimmed.startsWith('//');
  const startsBlock = trimmed.startsWith('/*');
  const insideBlock = trimmed.startsWith('*');
  return startsLineComment || startsBlock || insideBlock;
}

// Ist die Zeile die Deklaration einer benannten Funktion ("function name", auch export und async)?
function isFunctionDeclaration(line) {
  return /^\s*(export\s+)?(default\s+)?(async\s+)?function\s*\*?\s*[A-Za-z_$][\w$]*\s*\(/.test(line);
}

// Ist die Zeile eine Konstante mit Pfeilfunktion ("const name = (...) =>" oder "const name = async x =>")?
function isArrowFunctionConstant(line) {
  return /^\s*(export\s+)?const\s+[A-Za-z_$][\w$]*\s*=\s*(async\s+)?(\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/.test(line);
}

// Ist die Zeile der Anfang einer Methode in einer Klasse ("  name(args) {", auch async, static, get, set)?
function isMethodDeclaration(line) {
  const match = /^ {2}(static\s+)?(async\s+)?(get\s+|set\s+)?([A-Za-z_$][\w$]*)\s*\([^)]*\)\s*\{\s*$/.exec(line);
  if (match === null) {
    return false;
  }
  const methodName = match[4];
  return !NOT_METHOD_NAMES.includes(methodName);
}

// Jede Datei beginnt mit einem Kommentar (Zeile 1).
test('Kommentarregeln: jede Datei beginnt mit einem Kommentar', function () {
  const files = readJavaScriptFiles();
  assert.ok(files.length >= 5, 'zu wenige Dateien gefunden: ' + files.length);
  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    assert.equal(isCommentLine(file.lines[0]), true, file.name + ':1 beginnt nicht mit einem Kommentar');
  }
});

// Ueber jeder Funktion, Pfeilfunktion-Konstante und Methode steht unmittelbar eine Kommentarzeile.
test('Kommentarregeln: ueber jeder Funktion steht ein Kommentar', function () {
  const files = readJavaScriptFiles();
  let checkedCount = 0;
  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    for (let lineIndex = 0; lineIndex < file.lines.length; lineIndex++) {
      const line = file.lines[lineIndex];
      const isFunction = isFunctionDeclaration(line) || isArrowFunctionConstant(line) || isMethodDeclaration(line);
      if (!isFunction) {
        continue;
      }
      checkedCount++;
      const hasCommentAbove = lineIndex > 0 && isCommentLine(file.lines[lineIndex - 1]);
      assert.equal(hasCommentAbove, true, file.name + ':' + (lineIndex + 1) + ' hat keinen Kommentar ueber: ' + line.trim());
    }
  }
  assert.ok(checkedCount >= 30, 'zu wenige Funktionen gefunden: ' + checkedCount);
});

// Verbotene Aufrufe (Ketten wie map/filter/reduce und forEach) kommen im Quelltext nicht vor.
test('Kommentarregeln: keine verbotenen Aufrufe im Quelltext', function () {
  const files = readJavaScriptFiles();
  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    for (let lineIndex = 0; lineIndex < file.lines.length; lineIndex++) {
      const line = file.lines[lineIndex];
      if (isCommentLine(line)) {
        continue;
      }
      for (let j = 0; j < FORBIDDEN_CALLS.length; j++) {
        const forbidden = FORBIDDEN_CALLS[j];
        assert.equal(line.includes(forbidden), false, file.name + ':' + (lineIndex + 1) + ' enthaelt "' + forbidden + '"');
      }
    }
  }
});

// Der Test selbst erkennt Verstoesse: eine Funktion ohne Kommentar wird als solche erkannt.
test('Kommentarregeln: die Erkennung findet Funktionen, Pfeilfunktionen und Methoden', function () {
  assert.equal(isFunctionDeclaration('export async function foo(a) {'), true);
  assert.equal(isFunctionDeclaration('  function inner() {'), true);
  assert.equal(isFunctionDeclaration('  const x = function () {'), false);
  assert.equal(isArrowFunctionConstant('const add = (a, b) => a + b;'), true);
  assert.equal(isMethodDeclaration('  add(message) {'), true);
  assert.equal(isMethodDeclaration('  if (x) {'), false);
  assert.equal(isCommentLine('  // Kommentar'), true);
  assert.equal(isCommentLine('  const a = 1;'), false);
});
