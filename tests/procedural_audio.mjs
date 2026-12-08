import test from 'node:test';
import assert from 'node:assert/strict';
import {SOUND_LENGTHS,synthesizeSound} from '../src/renderer/audio/proceduralSound.js';
import {ShipAudio,localAudioUrl} from '../src/renderer/audio/shipAudio.js';

test('every generic PCM signal is deterministic, bounded, audible and ends without clicks',()=>{
  const lengths=Object.entries(SOUND_LENGTHS);
  const seen=new Set();
  for(const [name,seconds] of lengths){
    const {samples,sampleRate}=synthesizeSound(name,12000);
    assert.equal(samples.length,Math.round(seconds*sampleRate));
    assert.deepEqual(samples,synthesizeSound(name,12000).samples);
    let max=0,sum=0;
    for(const x of samples){max=Math.max(max,Math.abs(x));sum+=x*x;}
    assert.ok(max<=.901&&max>.04&&sum/samples.length>.00001,name);
    assert.ok(Math.abs(samples[0]-samples.at(-1))<.03,name);
    seen.add(max);
  }
  assert.equal(seen.size,lengths.length);
  assert.equal(synthesizeSound('missing'),null);
});

class AudioCtx {
  constructor(){this.state='running';this.destination={};this.currentTime=0;this.started=[];}
  createBuffer(_channels,length,rate){
    const samples=new Float32Array(length);
    return {duration:length/rate,getChannelData:()=>samples};
  }
  createGain(){
    const gain={value:1};
    for(const m of ['setValueAtTime','setTargetAtTime','linearRampToValueAtTime','cancelScheduledValues'])
      gain[m]=(v)=>{gain.value=v;};
    const node={gain,connect:to=>to,disconnect(){}};
    return node;
  }
  createDynamicsCompressor(){return {threshold:{},knee:{},ratio:{},attack:{},release:{},connect:to=>to};}
  createBufferSource(){
    const src={buffer:null,connect:to=>to,disconnect(){},start:()=>this.started.push(src),stop(){}};
    return src;
  }
  async suspend(){this.state='suspended';}
  async resume(){this.state='running';}
  async decodeAudioData(){return {duration:2.25,custom:true};}
}
test('clean media-free player starts flight and effect audio, honors pause/volume, retains configured gameplay lengths',async()=>{
  globalThis.window={AudioContext:AudioCtx};
  const player=new ShipAudio({enabled:true});
  try{
    await player.init();
    assert.equal(player.buffers.size,7);
    player.setVolumes({master:0,flight:.35,effects:.14});
    assert.equal(player.master.gain.value,0);assert.equal(player.buses.flight.gain.value,.35);assert.equal(player.buses.effects.gain.value,.14);
    player.play('opsButton');
    player.setLoop('engine',true);player.setLoop('engine',true);
    assert.equal(player.ctx.started.length,2);
    assert.equal(player.startPhaser(),6);
    await player.prepareCombat({pulse:{duration_s:2.48,interval_s:.22}},()=>undefined);
    assert.equal(player.startPulse(),0);
    assert.equal(player.pulseSrc.src.buffer.duration,2.48);
    player.setPaused(true);
    assert.equal(player.ctx.state,'suspended');
    player.play('shieldDown');player.playTorpedoLaunch();
    assert.equal(player.ctx.started.length,4);
    player.setPaused(false);player.playTorpedoHit();
    assert.equal(player.ctx.started.length,5);
  }finally{delete globalThis.window;}
});

test('local import wins and other sources are never fetched',async()=>{
  globalThis.window={AudioContext:AudioCtx};
  const fetchBefore=globalThis.fetch, calls=[];
  globalThis.fetch=async (url,options)=>{calls.push([url,options.redirect]);return {ok:true,arrayBuffer:async()=>new ArrayBuffer(4)};};
  try{
    assert.equal(localAudioUrl('app://bundle/ships/Local/audio/custom.wav'),true);
    for(const url of ['http://example.com/clip.wav','https://example.com/private.wav','file:///tmp/a.wav','app://outside/ships/a.wav','app://bundle/ships/../private.wav'])
      assert.equal(localAudioUrl(url),false);
    const audio=new ShipAudio({enabled:true,sources:{engine:'https://example.com/engine.wav'}});
    await audio.init();
    await audio.prepareCombat({},(_def,key)=>({phaser:'app://bundle/ships/Local/audio/custom.wav',pulse:'https://example.com/pulse.wav'})[key]);
    assert.deepEqual(calls,[['app://bundle/ships/Local/audio/custom.wav','error']]);
    assert.equal(audio.startPhaser(),2.25);
    assert.ok(audio.phaserSrc.src.buffer.custom);
    assert.equal(audio.startPulse(),0);
    assert.ok(!audio.pulseSrc.src.buffer.custom);
  }finally{delete globalThis.window;globalThis.fetch=fetchBefore;}
});
