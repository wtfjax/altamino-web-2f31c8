import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import ffmpeg from 'ffmpeg-static';
import { mkdtemp, readFile, unlink, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { byteRange, transcodeAudio, fastStartMp4, AudioMedia } from '../server/audio.js';

test('Range permite avançar e voltar no áudio convertido', () => {
  assert.deepEqual(byteRange('bytes=0-9', 100), { start: 0, end: 9, partial: true });
  assert.deepEqual(byteRange('bytes=40-', 100), { start: 40, end: 99, partial: true });
  assert.deepEqual(byteRange('bytes=-10', 100), { start: 90, end: 99, partial: true });
  assert.equal(byteRange('bytes=100-', 100), null);
  assert.equal(byteRange('bytes=2-1', 100), null);
  assert.equal(byteRange('bytes=0-1,4-5', 100), null);
});

test('converte M4A com índice no final sem salvar áudio de usuário em disco', async () => {
  const root = process.platform === 'win32' && process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'Temp', 'opencode') : tmpdir();
  const directory = await mkdtemp(join(root, 'altamino-audio-test-'));
  const path = join(directory, 'silencio.m4a');
  try {
    await new Promise((resolve, reject) => {
      const child = spawn(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=24000:cl=mono', '-t', '0.2', '-c:a', 'aac', path], { windowsHide: true });
      child.stdout.resume(); child.stderr.resume(); child.once('error', reject); child.once('close', code => code === 0 ? resolve() : reject(new Error('Fixture M4A inválida.')));
    });
    const m4a = await readFile(path);
    const prepared = fastStartMp4(m4a);
    assert.ok(prepared.indexOf('moov') < prepared.indexOf('mdat'));
    assert.equal(prepared.length, m4a.length);
    const wav = await transcodeAudio(m4a, AbortSignal.timeout(10000));
    assert.equal(wav.toString('ascii', 0, 4), 'RIFF'); assert.ok(wav.length > 1000);
  } finally { await unlink(path).catch(() => {}); await rmdir(directory); }
});

test('conversão rejeita mensagem apagada e URL de áudio fora do serviço', async () => {
  const service = new AudioMedia();
  await assert.rejects(service.get({ request: async () => ({ message: { type: 100, mediaType: 110, mediaValue: 'https://media.altamino.top/a.m4a' } }) }, 'session', 0, 'thread', 'message'), error => error.status === 404);
  await assert.rejects(service.get({ request: async () => ({ message: { type: 2, mediaType: 110, mediaValue: 'https://127.0.0.1/private' } }) }, 'session', 0, 'thread', 'message'), error => error.status === 422);
});

test('converte AAC real em WAV PCM com tamanhos corretos, sem arquivos temporários', async () => {
  // Fixture de teste: 0,2 segundo de silêncio. Nenhum áudio de usuário é usado nos testes.
  const aac = await new Promise((resolve, reject) => {
    const process = spawn(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=24000:cl=mono', '-t', '0.2', '-c:a', 'aac', '-f', 'adts', 'pipe:1'], { windowsHide: true });
    const chunks = [];
    process.stdout.on('data', chunk => chunks.push(chunk)); process.stderr.resume(); process.on('error', reject);
    process.on('close', code => code === 0 ? resolve(Buffer.concat(chunks)) : reject(new Error('Não foi possível criar a fixture AAC.')));
  });
  const wav = await transcodeAudio(aac, AbortSignal.timeout(10000));
  assert.equal(wav.toString('ascii', 0, 4), 'RIFF');
  assert.equal(wav.toString('ascii', 8, 12), 'WAVE');
  assert.equal(wav.readUInt32LE(4), wav.length - 8);
  assert.ok(wav.length > 1000);
});
