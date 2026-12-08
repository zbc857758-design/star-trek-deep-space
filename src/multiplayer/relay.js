import { createServer } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { VERSION, TTL, MAX_PEERS, readPose, peerId, roomCode, worldId, isPrivateIPv4 } from './protocol.js';

export function makeRelay({ secret = randomBytes(12).toString('hex'), world = null, now = Date.now } = {}) {
  if (world !== null && !worldId(world)) throw new TypeError('invalid world');
  if (!roomCode(secret)) throw new TypeError('invalid room code');
  const peers = new Map();
  const match = (h) => typeof h === 'string' && /^Bearer [a-f0-9]{24}$/.test(h)
    && timingSafeEqual(Buffer.from(h.slice(7)),Buffer.from(secret));
  const server = createServer({ requestTimeout: 4000, headersTimeout: 4000, keepAliveTimeout: 2000 },
    async (req,res) => {
      const respond = (status, body) => {
        if (res.destroyed) return;
        res.writeHead(status, {'Content-Type':'application/json','Cache-Control':'no-store'});
        res.end(JSON.stringify(body));
      };
      const probe = req.method === 'GET' && req.url === '/v2/room';
      if (!probe && (req.method !== 'POST' || req.url !== '/v2/state')) return respond(404,{error:'route'});
      if (!match(req.headers.authorization)) return respond(401,{error:'room'});
      if (probe) return respond(200,{v:VERSION,world});
      if (req.headers['content-type'] !== 'application/json') return respond(415,{error:'format'});
      if (+req.headers['content-length'] > 2048) return respond(413,{error:'length'});
      try {
        let size = 0;
        const chunks = [];
        for await (const bytes of req) {
          size += bytes.length;
          if (size > 2048) { req.destroy(); return; }
          chunks.push(bytes);
        }
        const body = Buffer.concat(chunks).toString('utf8');
        let state;
        try { state = JSON.parse(body); } catch { return respond(400,{error:'json'}); }
        const pose = readPose(state?.pose);
        if (!pose || state.v !== VERSION || !peerId(state.id) || !worldId(state.world))
          return respond(400,{error:'state'});
        if (world !== null && state.world !== world) return respond(409,{error:'world'});
        const time = now();
        for (const [id,p] of peers) if (time-p.seen >= TTL) peers.delete(id);
        if (!peers.has(state.id) && peers.size >= MAX_PEERS) return respond(409,{error:'full'});
        peers.set(state.id,{pose,world:state.world,seen:time});
        return respond(200,{ v:VERSION, peers:[...peers].filter(([id,p])=>id!==state.id && p.world===state.world)
          .map(([id,p])=>({id,pose:p.pose})) });
      } catch { return respond(400,{error:'request'}); }
    });
  server.maxConnections = 32;
  return {server,secret};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.argv.find(a=>a.startsWith('--port='))?.slice(7) || 3765);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('invalid port');
  const lan = process.argv.find(a=>a.startsWith('--lan='))?.slice(6);
  if (lan && !isPrivateIPv4(lan)) throw new Error('use a private LAN IPv4 address');
  const host = lan || '127.0.0.1';
  const {server,secret} = makeRelay({world:process.argv.find(a=>a.startsWith('--world='))?.slice(8) ?? null});
  server.listen(port,host,()=>{
    console.log('深空联机实验 · 监听 ' + host + ':' + port + '，房间口令 ' + secret);
    if (lan) console.log('仅可信局域网使用；不要开放公网端口。');
  });
}
