import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {summarizeRtcStats,observeRtc} from '../src/rtc-diagnostics.js';
function transport() {
  const t=new EventEmitter();
  t.ice='checking';t.pc='connecting';t.negotiation='stable';
  t.getICEConnectionState=()=>t.ice;
  t.getConnectionState=()=>t.pc;
  t.getSignallingState=()=>t.negotiation;
  t.getStats=async()=>new Map([
    ['local',{type:'local-candidate',candidateType:'relay',address:'private-address',url:'private-turn-url',username:'private-user'}],
    ['remote',{type:'remote-candidate',address:'private-address'}],
    ['pair',{type:'candidate-pair',state:'succeeded',localCandidateId:'private-id'}],
    ['audio',{type:'inbound-rtp',kind:'audio',packetsReceived:12,ssrc:'private-ssrc'}],
  ]);
  return t;
}
function fixture(){
  const room=new EventEmitter();room.engine=new EventEmitter();
  const tx=transport(),rx=transport();
  return {room,tx,rx};
}
test('estatísticas exportam só contagens, não endereços/URLs/SSRC/identidade', () => {
  const privateCandidate={type:'local-candidate',candidateType:'relay'};
  Object.defineProperty(privateCandidate,'address',{get(){throw Error('must not access address');}});
  const summary=summarizeRtcStats(new Map([['x',privateCandidate],['audio',{type:'inbound-rtp',kind:'audio',packetsReceived:42,token:'private-token'}]]));
  assert.deepEqual(summary,{localCandidates:1,remoteCandidates:0,relays:1,succeededPairs:0,failedPairs:0,audioPackets:42});
  assert.doesNotMatch(JSON.stringify(summary),/private|token|address/);
});
test('monitor registra estados reais e sinal, sem refletir dados privados', async () => {
  const {room,tx,rx}=fixture();let output='';
  const monitor=observeRtc(room,value=>output=value);
  room.engine.emit('transportsCreated',tx,rx);room.emit('signalConnected');
  await monitor.sample();
  assert.match(monitor.summary(),/signal=joined/);
  assert.match(monitor.summary(),/RX=checking\/connecting\/stable/);
  assert.match(monitor.summary(),/relay=1/);
  assert.match(monitor.summary(),/audioPackets=12/);
  assert.doesNotMatch(output,/private-address|private-turn-url|private-user|private-id|private-ssrc/);
  monitor.dispose();
});
test('fechamento do SDK preserva última evidência anterior, não só closed', async () => {
  const {room,tx,rx}=fixture();const monitor=observeRtc(room);
  room.engine.emit('transportsCreated',tx,rx);await monitor.sample();
  rx.ice='failed';await monitor.sample();
  rx.ice='closed';tx.ice='closed';await monitor.sample();
  assert.match(monitor.summary(),/RX=failed/);monitor.dispose();
});
test('estados desconhecidos não refletem strings arbitrárias e histórico é limitado', async () => {
  const {room,tx,rx}=fixture();let output='';
  const monitor=observeRtc(room,value=>output=value);
  room.engine.emit('transportsCreated',tx,rx);rx.ice='private-raw-state';
  for(let i=0;i<20;i++)await monitor.sample();
  assert.match(output,/RX=unknown/);assert.doesNotMatch(output,/private-raw-state/);
  assert.equal(output.split('\n').length,12);
  monitor.dispose();
});
test('cleanup remove observadores; recriar engine não mantém listeners antigos', async () => {
  const {room,tx,rx}=fixture();const monitor=observeRtc(room);
  const oldEngine=room.engine;
  oldEngine.emit('transportsCreated',tx,rx);await monitor.sample();
  room.engine=new EventEmitter();room.emit('connectionStateChanged');
  assert.equal(oldEngine.listenerCount('closing'),0);
  monitor.dispose();
  assert.equal(room.listenerCount('signalConnected'),0);
  assert.equal(room.engine.listenerCount('closing'),0);
  assert.equal(tx.listenerCount('stateChanged'),0);
  assert.equal(rx.listenerCount('stateChanged'),0);
});
