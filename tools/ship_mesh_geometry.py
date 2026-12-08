import struct
import json
import numpy as np

def load_glb(path, length):
    raw=path.read_bytes()
    assert raw[:4]==b'glTF' and struct.unpack_from('<I',raw,4)[0]==2
    jl, jt=struct.unpack_from('<II',raw,12)
    assert jt==0x4e4f534a
    doc=json.loads(raw[20:20+jl])
    bl, bt=struct.unpack_from('<II',raw,20+jl)
    assert bt==0x004e4942
    buf=memoryview(raw)[28+jl:28+jl+bl]
    types={5121:'u1',5123:'<u2',5125:'<u4',5126:'<f4'}
    widths={'SCALAR':1,'VEC3':3}
    def read(idx):
        a=doc['accessors'][idx]
        assert 'sparse' not in a
        v=doc['bufferViews'][a['bufferView']]
        assert v.get('buffer',0)==0
        dtype=np.dtype(types[a['componentType']])
        w=widths[a['type']]
        return np.ndarray((a['count'],w), dtype, buf, v.get('byteOffset',0)+a.get('byteOffset',0),
                          (v.get('byteStride',dtype.itemsize*w),dtype.itemsize))
    def trs(n):
        if 'matrix' in n: return np.array(n['matrix'],dtype=float).reshape((4,4),order='F')
        x,y,z,w=n.get('rotation',[0,0,0,1])
        R=np.array([[1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w)],
                    [2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w)],
                    [2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)]])
        M=np.eye(4); M[:3,:3]=R@np.diag(n.get('scale',[1,1,1])); M[:3,3]=n.get('translation',[0,0,0])
        return M
    vertex_list=[]; tri_list=[]; group=[]
    meta={}
    def walk(i,parent):
        n=doc['nodes'][i]; M=parent@trs(n)
        if 'mesh' in n:
            mesh=doc['meshes'][n['mesh']]
            for p in mesh['primitives']:
                assert p.get('mode',4)==4 and 'KHR_draco_mesh_compression' not in p.get('extensions',{})
                v=read(p['attributes']['POSITION']).astype(float)
                v=v@M[:3,:3].T+M[:3,3]
                ix=read(p['indices']).reshape(-1) if 'indices' in p else np.arange(len(v))
                t=v[ix.reshape(-1,3)]
                ma=doc.get('materials',[])[p['material']] if 'material' in p else {}
                idx=len(meta); meta[idx]={'mesh':mesh.get('name',n.get('name',str(n['mesh']))),'material':ma.get('name','default'),'alpha':ma.get('alphaMode','OPAQUE')}
                vertex_list.append(v); tri_list.append(t); group.append(np.full(len(t),idx,dtype=int))
        for c in n.get('children',[]): walk(c,M)
    for i in doc['scenes'][doc.get('scene',0)]['nodes']: walk(i,np.eye(4))
    v=np.concatenate(vertex_list); vs=np.concatenate([a[::5] for a in vertex_list])
    lo,hi=vs.min(axis=0),vs.max(axis=0)
    center=(hi+lo)/2; sc=length/np.max(hi-lo)
    return (v-center)*sc,(np.concatenate(tri_list)-center)*sc,np.concatenate(group),meta

def tube_hits(tri, direction, pivot, half_uv, s_low=0, s_high=8000):
    # Exact polygon clipping against the six faces of a rectangular swept volume.
    d=np.asarray(direction,dtype=float); d/=np.linalg.norm(d)
    ref=np.array([0.,1.,0.]) if abs(d[1])<0.999 else np.array([1.,0.,0.])
    side=np.cross(ref,d); side/=np.linalg.norm(side); up=np.cross(d,side)
    q=(tri-np.asarray(pivot))@np.array([side,up,d]).T
    low=np.array([-half_uv[0],-half_uv[1],s_low])
    high=np.array([half_uv[0],half_uv[1],s_high])
    possible=((q.max(axis=1)>=low).all(axis=1)&(q.min(axis=1)<=high).all(axis=1))
    best=None
    for t in q[possible]:
        poly=list(t)
        for a in range(3):
            for limit,sign in [(low[a],1),(high[a],-1)]:
                if not poly: break
                result=[]
                for j,v in enumerate(poly):
                    u=poly[j-1]
                    inside_v=(v[a]-limit)*sign>=0
                    inside_u=(u[a]-limit)*sign>=0
                    if inside_v!=inside_u:
                        result.append(u+(v-u)*((limit-u[a])/(v[a]-u[a])))
                    if inside_v: result.append(v)
                poly=result
            if not poly: break
        if poly:
            outer=max(p[2] for p in poly)
            best=outer if best is None else max(outer,best)
    return None if best is None else float(best)
