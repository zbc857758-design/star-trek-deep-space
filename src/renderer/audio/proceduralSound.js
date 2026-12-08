// Original gameplay audio synthesized from waveforms and filtered noise.
// No soundfont, sample, downloaded media, or franchise-specific cues.
const TAU=2*Math.PI;
export const SOUND_LENGTHS=Object.freeze({
  engine:1.6,rcs:1.2,warpEngage:2.12,warpExit:6.96,opsButton:.17,
  shieldDown:.57,shipExplode:1.48,phaser:6,torpedoLaunch:.44,torpedoHit:.86,pulse:1.28,
});
const clamp=(x,lo=0,hi=1)=>Math.max(lo,Math.min(hi,x));
const ramp=(t,a,b)=>{const p=clamp((t-a)/(b-a));return p*p*(3-2*p);};
const tone=(cycles)=>Math.sin(TAU*cycles);
const sweep=(t,f,delta,total)=>tone(f*t+delta*t*t/(2*total));

export function synthesizeSound(name,sampleRate=22050,options={}){
  if(!Object.hasOwn(SOUND_LENGTHS,name))return null;
  const sampleHz=clamp(Math.round(Number(sampleRate)||22050),8000,48000);
  const duration=name==='pulse' ? clamp(Number(options.duration)||SOUND_LENGTHS.pulse,.2,12) : SOUND_LENGTHS[name];
  const interval=clamp(Number(options.interval)||.16,.06,.7);
  const samples=new Float32Array(Math.round(sampleHz*duration));
  const tFinal=(samples.length-1)/sampleHz, period=samples.length/sampleHz;
  let seed=Array.from(name).reduce((v,c)=>Math.imul(v^c.charCodeAt(0),16777619)>>>0,2166136261);
  let slow=0,mid=0,fast=0;
  for(let i=0;i<samples.length;i++){
    const t=i/sampleHz, u=t/period;
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    const n=seed/0x7fffffff-1;
    slow+=.018*(n-slow);mid+=.11*(n-mid);fast+=.41*(n-fast);
    const hiss=fast-mid,rumble=mid-slow;
    const end=1-ramp(t,tFinal-.045,tFinal);
    let sound=0;
    switch(name){
      case 'engine': { // Periodic tones; noise window keeps the seam click-free.
        const edge=ramp(t,0,.08)*(1-ramp(t,tFinal-.08,tFinal));
        sound=(.23*tone(66*u)+.14*tone(132*u)+.061*tone(205*u))*(.87+.13*tone(3*u))
          +.48*edge*rumble;
        break;
      }
      case 'rcs':{
        const edge=ramp(t,0,.09)*(1-ramp(t,tFinal-.09,tFinal));
        sound=(.81*hiss+.42*rumble)*edge*(.82+.18*tone(15*u))
          +.045*tone(114*u);
        break;
      }
      case 'warpEngage': {
        const spool=ramp(t,0,.89)*(1-ramp(t,1.68,2.06));
        const kick=ramp(t,1.39,1.48)*(1-ramp(t,1.53,1.94));
        sound=spool*(.34*sweep(t,55,240,duration)+.14*sweep(t,126,425,duration)+.34*rumble)
          +kick*(.48*sweep(t,51,78,duration)+.55*hiss);
        break;
      }
      case 'warpExit':
        sound=ramp(t,0,.025)*Math.exp(-.86*t)*(.32*sweep(t,128,-118,duration)
          +.14*sweep(t,294,-279,duration)+.52*hiss*Math.exp(-.8*t)+.28*rumble);
        break;
      case 'opsButton':
        sound=ramp(t,0,.006)*Math.exp(-22*t)*(.48*sweep(t,610,95,duration)+.18*tone(980*t));break;
      case 'shieldDown':
        sound=ramp(t,0,.008)*Math.exp(-5.8*t)*(.37*sweep(t,690,-525,duration)
          +.22*tone(147*t)+.43*hiss);break;
      case 'shipExplode':
      case 'torpedoHit': {
        const decay=name==='shipExplode'?2.2:4.2;
        sound=ramp(t,0,.013)*Math.exp(-decay*t)*(.59*sweep(t,74,-65,duration)
          +1.02*rumble+.52*hiss*Math.exp(-4*t));break;
      }
      case 'torpedoLaunch':
        sound=ramp(t,0,.01)*Math.exp(-7*t)*(.32*sweep(t,233,-196,duration)+.63*hiss+.21*rumble);break;
      case 'phaser':
        sound=ramp(t,0,.016)*(.26*tone(216*t+.17*tone(31*t))
          +.12*tone(399*t+.18*tone(46*t))+.26*hiss)*(.79+.21*tone(11*t));break;
      case 'pulse':{
        const hit=t%interval;
        sound=ramp(hit,0,.005)*Math.exp(-36*hit)*(.47*sweep(hit,169,-129,interval)+.36*hiss);break;
      }
    }
    const loop=name==='engine'||name==='rcs';
    samples[i]=clamp(sound*(loop ? 1 : end),-.9,.9);
  }
  return {sampleRate:sampleHz,samples};
}

export function synthesizedBuffer(ctx,name,options){
  const pcm=synthesizeSound(name,22050,options);
  if(!pcm)return null;
  const buffer=ctx.createBuffer(1,pcm.samples.length,pcm.sampleRate);
  buffer.getChannelData(0).set(pcm.samples);
  return buffer;
}
