import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Vector3, Ray, Raycaster, DoubleSide, Mesh, MeshBasicMaterial } from 'three'
import { Clay, History, snapshot, unpack } from '../src/clay.ts'
import { normalizeMesh } from '../src/files.ts'
const load=name=>unpack(Uint8Array.from(readFileSync('public/shapes/'+name+'.bin')).buffer,name)
for(const name of ['cat','sphere','cube','ring','vase']) test(name+': closed and consistently wound',()=>{
  const {positions:p,indices:f,shade}=load(name)
  const n=shade.length,edges=new Map()
  assert.equal(p.length,3*n)
  assert.ok(p.every(Number.isFinite))
  assert.ok(n>35000)
  for(let i=0;i<f.length;i+=3){
    for(let j=0;j<3;j++){
      const a=f[i+j],b=f[i+(j+1)%3]
      assert.ok(a<n&&b<n&&a!==b)
      const key=Math.min(a,b)*n+Math.max(a,b)
      const v=edges.get(key)||0
      edges.set(key,v+(a<b?1:100000))
    }
  }
  const bad=[...edges.values()].filter(v=>v!==100001)
  assert.equal(bad.length,0)
})
function hit(model,x){
  let min=Infinity,vertex=-1
  const p=model.data.positions, point=new Vector3(x,0,Math.sqrt(1.16**2-x*x)),v=new Vector3()
  for(let i=0;i<p.length;i+=3) {
    const dist=v.fromArray(p,i).distanceToSquared(point)
    if(dist<min){min=dist;vertex=i/3}
  }
  return {vertex,point,normal:point.clone().normalize(),radius:.38,strength:.72,traveled:0,mirror:false}
}
test('Grab displaces the front only, undo and redo restore exact coordinates',()=>{
  const model=new Clay(load('sphere')),base=snapshot(model.data),history=new History()
  const anchor=hit(model,0)
  history.push(base)
  model.dab({...anchor,tool:'grab'},new Vector3(.18,0,.05),.035)
  const p=model.data.positions
  assert.ok(p[anchor.vertex*3]>.14)
  for(let j=0;j<p.length;j+=3) if(p[j+2]<.5) assert.equal(p[j],base.positions[j])
  const undo=history.step(model.data,false)
  assert.equal(undo,base)
  assert.deepEqual(history.step(undo,true).positions,p)
})
test('Press and build act in opposite directions and mirror across X',()=>{
  for(const tool of ['build','press']){
    const m=new Clay(load('sphere')),a=hit(m,.61),b=hit(m,-.61)
    const {positions:p}=m.data,z=p[3*a.vertex+2],other=p[3*b.vertex+2]
    m.dab({...a,tool,mirror:true},new Vector3(),.05)
    const dir=tool==='press'?-1:1
    assert.ok((p[3*a.vertex+2]-z)*dir>.009)
    assert.ok((p[3*b.vertex+2]-other)*dir>.009)
  }
})
test('Smooth relaxes a peak, pinch moves neighbors, all coordinates stay finite',()=>{
  const m=new Clay(load('sphere')),a=hit(m,0),p=m.data.positions
  const k=a.vertex*3+2
  p[k]+=.08
  const peak=p[k]
  m.dab({...a,tool:'smooth'},new Vector3(),.04)
  assert.ok(p[k]<peak-.03)
  const before=p.slice()
  m.dab({...a,tool:'pinch'},new Vector3(),.04)
  assert.ok(p.some((x,i)=>Math.abs(x-before[i])>.001))
  assert.ok(p.every(Number.isFinite))
})
test('Import rejects empty data and welds/subdivides coarse meshes',()=>{
  assert.throws(()=>normalizeMesh(new Float32Array(9)))
  const data=normalizeMesh(new Float32Array([0,0,0,1,0,0,0,1,0,0,1,0,1,0,0,1,1,0]))
  assert.ok(data.indices.length>60000)
  assert.deepEqual(data.positions,data.original)
  assert.ok(data.shade.length<data.indices.length/3)
})
test('Surface acceleration agrees with a full triangle scan before and after deformation',()=>{
  const model=new Clay(load('cat'))
  const mesh=new Mesh(model.geometry,new MeshBasicMaterial({side:DoubleSide}))
  const cast=new Raycaster(),direction=new Vector3(0,0,-1)
  for(let pass=0;pass<2;pass++){
    for(const [x,y] of [[.18,.34],[-.6,.85],[1.24,-.4],[-1,1.25],[.43,-1.05]]) {
      cast.set(new Vector3(x,y,5),direction)
      const full=cast.intersectObject(mesh,false)[0]
      const fast=model.surface.pick(cast.ray)
      assert.equal(!!fast,!!full)
      if(full)assert.ok(fast.point.distanceTo(full.point)<1e-5)
    }
    const contact=model.surface.pick(new Ray(new Vector3(.18,.34,5),direction))
    model.dab({...contact,tool:'grab',radius:.32,strength:.7,mirror:false,traveled:0},new Vector3(0,.16,.12),.03)
    model.update()
  }
})
test('Sustained pressure stays within one stroke budget',()=>{
  const model=new Clay(load('sphere')),a=hit(model,0)
  const stroke={...a,tool:'press'},k=a.vertex*3+2,p=model.data.positions
  const z=p[k]
  for(let i=0;i<200;i++) model.dab(stroke,new Vector3(),.05)
  assert.ok(z-p[k]>.18&&z-p[k]<=.625*a.radius)
})
