import { ConeGeometry, Group, Mesh, MeshBasicMaterial, Vector3, Quaternion } from 'three';
import { RATE_MS, TTL } from '../multiplayer/protocol.js';

export function createLanPeers(scene, exchange, { modelFor = () => null } = {}) {
  const peers = new Map();
  let next = 0, pending = false;
  const geometry = new ConeGeometry(0.24,1,4).rotateX(Math.PI/2);
  const material = new MeshBasicMaterial({color:0x5fece8,wireframe:true});
  const label = document.createElement('span');
  Object.assign(label.style,{position:'fixed',right:'12px',top:'35px',color:'#5fece8',zIndex:'5',pointerEvents:'none'});
  label.setAttribute('role','status');
  label.textContent = '联机 · 正在连接';
  document.body.append(label);
  let disposed = false;
  const status = text => { if (text !== label.textContent) label.textContent = text; };
  const remove = (id,peer) => { scene.remove(peer.root); peers.delete(id); };

  async function updateRemote(pose) {
    pending = true;
    try {
      const frame = await exchange(pose);
      if (disposed) return;
      if (!frame) { status('联机 · 连接中断，正在重试'); return; }
      // A healthy room returns the complete scene roster, not a diff.
      const present = new Set(frame.map(x=>x.id));
      for (const [id,peer] of peers) if (!present.has(id)) remove(id,peer);
      for (const {id,pose:remote} of frame) {
        let peer = peers.get(id);
        if (!peer) {
          const root = new Group();
          const marker = new Mesh(geometry,material);
          root.add(marker);
          scene.add(root);
          peer = { id, root, marker, at:new Vector3(...remote.p), target:new Vector3(), q:new Quaternion() };
          root.quaternion.set(...remote.q);
          peers.set(id,peer);
        }
        if (peer.pose?.ship !== remote.ship) {
          if (peer.model) peer.root.remove(peer.model);
          peer.model = modelFor(remote.ship);
          if (peer.model) peer.root.add(peer.model);
          peer.marker.visible = !peer.model;
        }
        peer.pose = remote;
        peer.target.set(...remote.p);
        // Jump to the new position rather than dragging a trail across a
        // planet on warp or interpolating across an arrival correction.
        if (peer.at.distanceToSquared(peer.target)>50000**2) peer.at.copy(peer.target);
        peer.q.set(...remote.q);
        peer.marker.scale.setScalar(Math.max(8,remote.length));
        peer.seen = performance.now();
      }
      status('联机 · 同场 '+peers.size+' 人');
    } catch { if (!disposed) status('联机 · 连接中断，正在重试'); }
    finally { pending = false; }
  }

  return {
    frame(dt, p, q, data, cam) {
      if (disposed) return;
      const now = performance.now();
      if (!pending && now >= next) {
        next = now+RATE_MS;
        void updateRemote({...data,p:[...p],q:q.toArray()});
      }
      const k = 1-Math.exp(-14*Math.max(0,dt));
      for (const [id,peer] of peers) {
        if (now-peer.seen > TTL) { remove(id,peer); continue; }
        peer.at.lerp(peer.target,k);
        peer.root.quaternion.slerp(peer.q,k);
        peer.root.position.subVectors(peer.at,cam);
        peer.root.visible = peer.root.position.lengthSq() < 2.5e11;
      }
    },
    roster() {
      return Array.from(peers.values(), ({id,pose}) => ({id,pose}));
    },
    dispose() {
      disposed = true;
      for (const [id,peer] of peers) remove(id,peer);
      geometry.dispose();
      material.dispose();
      label.remove();
    },
  };
}

export function flightPhase({ warp, pending, navState, intercept }) {
  if (pending) return 'engaging';
  if (warp) return navState === 'arriving' ? 'arriving' : 'warp';
  if (intercept) return 'intercept';
  if (['arrived','overshoot','aligning'].includes(navState)) return navState;
  return 'idle';
}
