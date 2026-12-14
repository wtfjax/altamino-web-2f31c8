/** Local, bounded, event-driven RTC diagnostics. No timers, storage, uploads,
 * identifiers, URLs, addresses, SDP, tokens, tracks or message contents. */
const iceStates = new Set(['new','checking','connected','completed','disconnected','failed','closed']);
const pcStates = new Set(['new','connecting','connected','disconnected','failed','closed']);
const signalStates = new Set(['stable','have-local-offer','have-remote-offer','have-local-pranswer','have-remote-pranswer','closed']);
const safe = (value, values) => values.has(value) ? value : 'unknown';
const count = value => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.min(Math.floor(value), 1e12) : 0;

export function summarizeRtcStats(stats) {
  const result = {localCandidates:0, remoteCandidates:0, relays:0, succeededPairs:0, failedPairs:0, audioPackets:0};
  for (const stat of stats?.values?.() || []) {
    if (stat.type === 'local-candidate') { result.localCandidates++; if(stat.candidateType === 'relay') result.relays++; }
    if (stat.type === 'remote-candidate') result.remoteCandidates++;
    if (stat.type === 'candidate-pair' && stat.state === 'succeeded') result.succeededPairs++;
    if (stat.type === 'candidate-pair' && stat.state === 'failed') result.failedPairs++;
    if (stat.type === 'inbound-rtp' && (stat.kind === 'audio' || stat.mediaType === 'audio')) result.audioPackets += count(stat.packetsReceived);
  }
  return result;
}
export function observeRtc(room, onChange = () => {}) {
  const started = Date.now(), history = [], retained = {};
  const disposers = [], transportDisposers = [], engineDisposers = [];
  let boundEngine, manager;
  let disposed = false, generation = 0, signal = false;
  const transports = {tx:undefined, rx:undefined};
  function listen(target, event, callback, list = disposers) {
    if (!target?.on || !target?.off) return;
    target.on(event, callback); list.push(() => target.off(event, callback));
  }
  function readState(transport, method, allowed) {
    try { return safe(transport?.[method]?.(), allowed); } catch { return 'unknown'; }
  }
  function frame(transport) {
    return {
      ice:readState(transport,'getICEConnectionState',iceStates),
      pc:readState(transport,'getConnectionState',pcStates),
      negotiation:readState(transport,'getSignallingState',signalStates),
    };
  }
  function summary() {
    const part = side => {
      const value=retained[side];
      if(!value)return side.toUpperCase()+'=unavailable';
      const s=value.stats;
      return side.toUpperCase()+'='+value.ice+'/'+value.pc+'/'+value.negotiation
        +(s ? ';local='+s.localCandidates+';remote='+s.remoteCandidates+';relay='+s.relays+';pairs='+s.succeededPairs+';failedPairs='+s.failedPairs+';audioPackets='+s.audioPackets : '');
    };
    return 'mode='+safe(manager?.mode,new Set(['subscriber-primary','publisher-primary','publisher-only']))+';needsTX='+(manager?.needsPublisher===true?'true':manager?.needsPublisher===false?'false':'unknown')+';signal='+ (signal?'joined':'not-confirmed')+' | '+part('rx')+' | '+part('tx');
  }
  function publish() { if(!disposed) onChange(history.join('\n')); }
  function remember(event) {
    if(disposed)return;
    history.push(((Date.now()-started)/1000).toFixed(1)+'s '+event+' '+summary());
    if(history.length>12)history.shift();
    publish();
  }
  async function sample(event = 'state') {
    if(disposed)return;
    const attempt=++generation;
    const results=await Promise.all(['rx','tx'].map(async side => {
      const transport=transports[side]; if(!transport)return;
      const state=frame(transport);
      // Keep the last useful state when SDK teardown precedes connect rejection.
      if(state.ice==='closed' && retained[side])return;
      let stats;
      try { const report=await transport.getStats?.(); if(report)stats=summarizeRtcStats(report); } catch {}
      return {side,value:{...state,...(stats?{stats}:{})}};
    }));
    if(disposed || attempt!==generation)return;
    for(const result of results)if(result)retained[result.side]=result.value;
    remember(event);
  }
  function created(tx,rx) {
    manager=room?.engine?.pcManager;
    transportDisposers.splice(0).forEach(dispose=>dispose());
    transports.tx=tx;transports.rx=rx;
    for(const transport of [tx,rx]) listen(transport,'stateChanged',()=>void sample(),transportDisposers);
    void sample('transports');
  }
  function bindEngine() {
    if (room?.engine === boundEngine) return;
    engineDisposers.splice(0).forEach(fn=>fn());
    boundEngine=room?.engine;
    listen(boundEngine,'transportsCreated',created,engineDisposers);
    listen(boundEngine,'closing',()=>void sample('closing'),engineDisposers);
    if(boundEngine?.pcManager)created(boundEngine.pcManager.publisher,boundEngine.pcManager.subscriber);
  }
  listen(room,'connectionStateChanged',()=>{bindEngine();});
  listen(room,'signalConnected',()=>{bindEngine();signal=true;void sample('signal');});
  listen(room,'reconnecting',()=>{bindEngine();void sample('reconnecting');});
  listen(room,'signalReconnecting',()=>{bindEngine();void sample('signal-reconnecting');});
  listen(room,'reconnected',()=>{bindEngine();void sample('reconnected');});
  bindEngine();
  return {
    sample:()=>sample('snapshot'),
    summary,
    note(event) { if (['client-offer','client-offer-error'].includes(event)) remember(event); },
    dispose() {disposed=true;generation++;disposers.splice(0).forEach(fn=>fn());transportDisposers.splice(0).forEach(fn=>fn());engineDisposers.splice(0).forEach(fn=>fn());},
  };
}
