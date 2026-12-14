import {test} from 'node:test';
import assert from 'node:assert/strict';
import {startRtcLifecycle,rtcDisconnectIssue} from '../src/rtc-lifecycle.js';
const deferred = () => {let resolve; const promise=new Promise(r=>resolve=r); return {promise,resolve};};
test('troca de token aguarda connect antigo e fechamento antes de abrir nova identidade', async () => {
  const entered=deferred(), connectEnd=deferred(), closeEnd=deferred();
  const events=[];
  const first=startRtcLifecycle({
    connect:async()=>{events.push('old-connect');entered.resolve();await connectEnd.promise;},
    disconnect:async()=>{events.push('old-disconnect');connectEnd.resolve();await closeEnd.promise;},
  });
  await entered.promise;
  const previous=first.dispose();
  const next=startRtcLifecycle({previous,connect:async()=>{events.push('new-connect');},disconnect:async()=>{}});
  await Promise.resolve(); await Promise.resolve();
  assert.equal(events.includes('new-connect'),false);
  closeEnd.resolve();
  await next.started;
  assert.equal(events.at(-1),'new-connect');
  assert.equal(events.filter(e=>e==='old-disconnect').length,2);
  await next.dispose();
});
test('cleanup antes da fila liberar impede tentativa tardia e é idempotente', async () => {
  const gate=deferred(); let connects=0;
  const lifecycle=startRtcLifecycle({previous:gate.promise,connect:async()=>{connects++;},disconnect:async()=>{}});
  const cleanup=lifecycle.dispose();
  assert.equal(lifecycle.dispose(),cleanup);
  gate.resolve();await cleanup;
  assert.equal(connects,0);
});
test('falha no encerramento não trava a fila de conexões futuras', async () => {
  const first=startRtcLifecycle({connect:async()=>{},disconnect:async()=>{throw Error('unit-disconnect-failure');}});
  await first.started;
  let connected=false;
  const next=startRtcLifecycle({previous:first.dispose(),connect:async()=>{connected=true;},disconnect:async()=>{}});
  await next.started;assert.equal(connected,true);await next.dispose();
});
test('não reconecta contra remoção, sala fechada ou identidade duplicada', () => {
  for(const reason of [1,2,4,5,10]) assert.equal(rtcDisconnectIssue(reason).retry,false);
  for(const reason of [3,6,7,8,9,undefined]) assert.equal(rtcDisconnectIssue(reason).retry,true);
  assert.match(rtcDisconnectIssue(2).message,/RTC-DUPLICADO/);
  assert.match(rtcDisconnectIssue(9).message,/RTC-SINALIZACAO/);
});
