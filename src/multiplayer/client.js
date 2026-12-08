import { VERSION, readPose, peerId, relayEndpoint, roomCode, worldId, MAX_PEERS } from './protocol.js';

export function makeClient({ url, code, id, fetcher = fetch }) {
  const endpoint = relayEndpoint(url);
  if (!endpoint || !roomCode(code) || !peerId(id)) return null;
  let busy = false;
  async function exchange({ world, pose } = {}) {
    const clean = readPose(pose);
    if (busy || !clean || !worldId(world)) return null;
    busy = true;
    try {
      const r = await fetcher(endpoint,{
        method:'POST', redirect:'error', signal:AbortSignal.timeout(1000),
        headers:{'Content-Type':'application/json',Authorization:'Bearer '+code},
        body:JSON.stringify({v:VERSION,id,world,pose:clean}),
      });
      if (!r.ok) return null;
      const msg = await readJson(r, 8192);
      if (msg?.v !== VERSION || !Array.isArray(msg.peers) || msg.peers.length > MAX_PEERS-1) return null;
      return msg.peers.flatMap(p=>{
        const pose = readPose(p?.pose);
        return pose && p.id !== id && peerId(p.id) ? [{id:p.id,pose}] : [];
      });
    } catch { return null; } finally { busy = false; }
  }
  exchange.check = async (world) => {
    try {
      const response = await fetcher(new URL('/v2/room', endpoint), {
        method:'GET', redirect:'error', signal:AbortSignal.timeout(1500),
        headers:{Authorization:'Bearer '+code},
      });
      // The subsequent state request still enforces the room's scene.
      if (response.status === 401) return '口令不正确';
      if (!response.ok) return '房间不可用或版本不兼容';
      const msg = await readJson(response, 2048);
      if (msg?.v !== VERSION) return '房间版本不兼容';
      return msg.world !== null && msg.world !== world ? '场景不同，请选择和房主相同的世界' : '';
    } catch { return '无法连接房间'; }
  };
  return exchange;
}


async function readJson(response, limit) {
  const reader = response.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder();
  let bytes = 0, body = '';
  try {
    for (;;) {
      const {done,value} = await reader.read();
      if (done) break;
      if ((bytes += value.byteLength) > limit) {
        void reader.cancel().catch(()=>{});
        return null;
      }
      body += decoder.decode(value,{stream:true});
    }
    return JSON.parse(body+decoder.decode());
  } finally { reader.releaseLock(); }
}
