// Tests fuer die Profilbilder (public/js/avatars.js, render.js, main.js): Das Icon steht in der senderId, alle
// Fenster zeigen dasselbe, und eigene Nachrichten werden trotz des Icons als eigene erkannt.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { JSDOM } from 'jsdom';

import { AVATARS, buildSenderId, parseSenderId, chooseAvatarForSender } from '../public/js/avatars.js';
import { renderMessage } from '../public/js/render.js';
import { startApp } from '../public/js/main.js';
import { withIdleStream } from './fake-server.js';

const ROOM_A = '00000000-0000-4000-8000-00000000000a';
const indexHtml = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf-8');

// Baut eine Nachricht des Servers mit der angegebenen senderId.
function makeMessage(senderId) {
  return { id: 'm1', roomId: ROOM_A, senderId: senderId, senderName: 'Anna', content: 'hallo', sentAt: 1766090000 };
}

// Zu jedem Icon gibt es die Bilddatei.
test('Icons: zu jedem Icon gibt es eine Bilddatei', function () {
  assert.ok(AVATARS.length >= 6);
  for (let i = 0; i < AVATARS.length; i++) {
    const fileUrl = new URL('../public/img/avatars/' + AVATARS[i].file, import.meta.url);
    assert.equal(fs.existsSync(fileUrl), true, AVATARS[i].file + ' fehlt');
  }
});

// Bauen und Zerlegen ergibt wieder die Teile.
test('senderId: bauen und zerlegen ergibt wieder id und Icon', function () {
  const wireId = buildSenderId('abc-123', 'fisch');
  assert.equal(wireId, 'abc-123.fisch');
  assert.deepEqual(parseSenderId(wireId), { baseId: 'abc-123', avatarId: 'fisch' });
});

// Ohne Icon oder mit einem unbekannten Icon bleibt die ganze senderId erhalten.
test('senderId: ohne bekanntes Icon ist die ganze senderId die id', function () {
  assert.deepEqual(parseSenderId('curl-test'), { baseId: 'curl-test', avatarId: null });
  assert.deepEqual(parseSenderId('a.b.unbekannt'), { baseId: 'a.b.unbekannt', avatarId: null });
});

// Ein unbekanntes oder fehlendes Icon wird beim Bauen durch das Standard-Icon ersetzt.
test('senderId: ein unbekanntes Icon wird zum Standard-Icon', function () {
  assert.equal(buildSenderId('x', undefined), 'x.gruen');
  assert.equal(buildSenderId('x', 'gibtsnicht'), 'x.gruen');
});

// Nachrichten ohne Icon bekommen immer dasselbe Icon fuer denselben Absender.
test('Icon: ohne mitgeschicktes Icon ist die Wahl fuer denselben Absender gleich', function () {
  const first = chooseAvatarForSender('curl-test');
  const second = chooseAvatarForSender('curl-test');
  assert.equal(first.id, second.id);
  assert.equal(chooseAvatarForSender('u.pink').id, 'pink');
});

// Die Nachricht zeigt das Icon des Absenders.
test('Anzeige: die Nachricht zeigt das mitgeschickte Icon', function () {
  const doc = new JSDOM('<!DOCTYPE html><body></body>').window.document;
  const element = renderMessage(doc, makeMessage('abc.fisch'), 'jemand-anderes');
  assert.equal(element.querySelector('.message-avatar').getAttribute('src'), 'img/avatars/fisch.png');
});

// Die eigene Nachricht wird erkannt, obwohl an der senderId das Icon haengt.
test('Anzeige: eigene Nachricht mit angehaengtem Icon bekommt own', function () {
  const doc = new JSDOM('<!DOCTYPE html><body></body>').window.document;
  const own = renderMessage(doc, makeMessage('meine-id.pink'), 'meine-id');
  const other = renderMessage(doc, makeMessage('andere-id.pink'), 'meine-id');
  assert.equal(own.className, 'chat-message own');
  assert.equal(other.className, 'chat-message other');
});

// Ein Fenster ohne Icon-Wahl nimmt das Standard-Icon, ein Fenster mit Wahl schickt seine Wahl mit.
test('Anmelden: das gewaehlte Icon steht in der gesendeten senderId', async function () {
  const posts = [];
  const fetchImpl = async function (url, options) {
    if (options !== undefined && options.method === 'POST') {
      posts.push(JSON.parse(options.body));
      return { status: 202 };
    }
    if (url.startsWith('/api/stream')) {
      return withIdleStream(options);
    }
    return { status: 200, json: async function () { return []; } };
  };
  const dom = new JSDOM(indexHtml, { url: 'http://localhost/' });
  const doc = dom.window.document;
  const handle = startApp(doc, dom.window.sessionStorage, fetchImpl);

  assert.equal(doc.querySelectorAll('input[name="avatar"]').length, AVATARS.length);
  assert.equal(doc.querySelector('input[name="avatar"]:checked').value, 'gruen');

  doc.getElementById('name-input').value = 'Anna';
  doc.querySelector('input[name="avatar"][value="pink"]').checked = true;
  doc.getElementById('login-form').dispatchEvent(new dom.window.Event('submit', { cancelable: true, bubbles: true }));
  await handle.waitForLoad();

  doc.getElementById('message-input').value = 'Hallo';
  doc.getElementById('composer-form').dispatchEvent(new dom.window.Event('submit', { cancelable: true, bubbles: true }));
  await handle.waitForSend();

  assert.equal(posts.length, 1);
  assert.match(posts[0].senderId, /^[0-9a-f-]{36}\.pink$/);

  doc.getElementById('leave-button').click();
  await handle.waitForStream();
});

// Nach einem Raumwechsel bleibt das Icon.
test('Raumwechsel: das Icon bleibt gespeichert', async function () {
  const fetchImpl = async function (url, options) {
    if (url.startsWith('/api/stream')) {
      return withIdleStream(options);
    }
    return { status: 200, json: async function () { return []; } };
  };
  const dom = new JSDOM(indexHtml, { url: 'http://localhost/' });
  const doc = dom.window.document;
  const handle = startApp(doc, dom.window.sessionStorage, fetchImpl);
  doc.getElementById('name-input').value = 'Anna';
  doc.querySelector('input[name="avatar"][value="stern"]').checked = true;
  doc.getElementById('login-form').dispatchEvent(new dom.window.Event('submit', { cancelable: true, bubbles: true }));
  await handle.waitForLoad();

  const roomSwitch = doc.getElementById('room-switch');
  roomSwitch.value = '00000000-0000-4000-8000-00000000000b';
  roomSwitch.dispatchEvent(new dom.window.Event('change'));
  await handle.waitForLoad();

  assert.equal(dom.window.sessionStorage.getItem('chat.avatar'), 'stern');

  doc.getElementById('leave-button').click();
  await handle.waitForStream();
});
