import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const react = pathToFileURL(require.resolve('react')).href;
const runtime = pathToFileURL(require.resolve('react/jsx-runtime')).href;
async function component(file, replacements = {}) {
  const source = await readFile(new URL('../src/' + file, import.meta.url), 'utf8');
  let compiled = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.ReactJSX } }).outputText;
  for (const [key, value] of Object.entries({ react, 'react/jsx-runtime': runtime, ...replacements })) {
    compiled = compiled.replaceAll(`'${key}'`, JSON.stringify(value)).replaceAll(`"${key}"`, JSON.stringify(value));
  }
  return 'data:text/javascript;base64,' + Buffer.from(compiled).toString('base64');
}
// Renderiza os componentes reais, sem rede, microfone, câmera ou dados de usuário.
const api = await component('api.ts');
const presentation = await component('NativePresentation.tsx', {
  './api': api, './presentation.js': new URL('../src/presentation.js', import.meta.url).href,
});
const moduleUrl = await component('NativeCallHeader.tsx', {
  './NativePresentation': presentation, './call-roster.js': new URL('../src/call-roster.js', import.meta.url).href,
});
const { default: Header } = await import(moduleUrl);
const users = [
  { channelUid: 1, joinRole: 1, isHost: true, userProfile: { uid: 'unit-host', nickname: 'Unit host' } },
  { channelUid: 2, joinRole: 1, userProfile: { uid: 'unit-speaker', nickname: 'Unit speaker' } },
  { channelUid: 3, joinRole: 2, userProfile: { uid: 'unit-listener', nickname: 'Unit listener' } },
];
function render(speakingIds = [], connected = true) {
  return renderToStaticMarkup(createElement(Header, { users, speakingIds, connected, error: '', onControls() {}, onAudio() {}, onReconnect() {} }));
}
test('cabeçalho real põe anfitrião antes da faixa e apresentadores abaixo', () => {
  const html = render();
  assert.ok(html.indexOf('native-host-label') < html.indexOf('native-call-audience'));
  assert.ok(html.indexOf('native-call-audience') < html.indexOf('native-voice-presenters'));
  assert.match(html, /Anfitrião/);
});
test('header não desenha bordas de fala sem evento RTC e remove ao cessar atividade', () => {
  assert.equal(render().includes('native-speaking-ring'), false);
  assert.equal(render(['unit-speaker']).includes('native-speaking-ring'), true);
  assert.equal(render([]).includes('native-speaking-ring'), false);
});
test('header não destaca fala quando o transporte está desconectado', () => {
  assert.equal(render(['unit-host', 'unit-speaker'], false).includes('native-speaking-ring'), false);
});
test('header visual não monta outro player nem solicita captura', () => {
  const html = render();
  assert.doesNotMatch(html, /<audio|<video|getUserMedia|fake|demo/i);
  assert.match(html, /3 pessoas na sala/);
});