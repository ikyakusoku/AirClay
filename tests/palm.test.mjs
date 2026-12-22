import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Ray,Vector3} from 'three'
import {Clay,unpack} from '../src/clay.ts'
import {PalmTracker,palmMeasure} from '../src/palmInput.ts'
import {GestureFilter} from '../src/gestures.ts'
import {hand,palm,cup} from './hand.mjs'

const clay=(name='sphere')=>new Clay(unpack(Uint8Array.from(readFileSync('public/shapes/'+name+'.bin')).buffer,name))
const pick=(m,x=0,y=0)=>m.surface.pick(new Ray(new Vector3(x,y,5),new Vector3(0,0,-1)))
const grip=(m,x=0,y=0)=>({...pick(m,x,y),tool:'palm',radius:.44,strength:.65,axis:new Vector3(0,1,0),mirror:false})
function tracker(){
  const filter=new GestureFilter(),track=new PalmTracker()
  return (t,...hands)=>track.update(filter.update(hands,16/9,t),16/9,1200,600,t)
}
test('Pointing, a thumb-index pinch, an open palm moving in depth and a fist cannot start a palm stroke',()=>{
  const frame=tracker()
  const pad=frame(0,palm())[0]
  assert.ok(Math.abs(pad.x-600)<.1&&Math.abs(pad.y-300)<.1)
  for(const [i,h] of [hand('open'),hand('pinch'),hand('pinch'),palm(.5,.575,1.3),hand('fist'),hand('fist')].entries()){
    assert.equal(frame(40+i*40,h)[0].held,false)
  }
})
test('Cupping engages, both directions work, and straightening releases without moving the palm',()=>{
  const frame=tracker()
  frame(0,palm())
  frame(40,cup())
  assert.ok(frame(80,cup())[0].held)
  assert.ok(frame(160,cup(.5,.575,1.22))[0].depth<-.4)
  assert.ok(frame(240,cup(.5,.575,.78))[0].depth>.35)
  const up=frame(280,palm(.5,.575,.78))[0]
  assert.equal(up.held,false)
  assert.equal(up.depth,0)
  assert.equal(frame(320,palm(.5,.575,1.3))[0].held,false)
})
test('Straight fingers release even when held tightly together',()=>{
  const frame=tracker()
  frame(0,palm());frame(40,cup());frame(80,cup())
  assert.equal(frame(120,hand('open',.46,.328))[0].held,false)
})
test('A cupped hand first appearing or reappearing after occlusion cannot reattach until opened',()=>{
  const frame=tracker()
  for(const t of [0,40]) assert.equal(frame(t,cup())[0].held,false)
  frame(80,palm());frame(120,cup())
  assert.ok(frame(160,cup())[0].held)
  assert.deepEqual(frame(200),[])
  for(const t of [240,280]) assert.equal(frame(t,cup())[0].held,false)
})
test('Palm state follows the wrist when detection order reverses and one hand releases',()=>{
  const frame=tracker()
  frame(0,palm(.38),palm(.62))
  frame(40,cup(.38),cup(.62))
  assert.ok(frame(80,cup(.62),cup(.38)).every(p=>p.held))
  const [a,b]=frame(160,cup(.62,.575,.8),cup(.38,.575,1.2))
  assert.ok(a.depth>.3&&b.depth<-.3)
  const [left,right]=frame(200,palm(.38,.575,1.2),cup(.62,.575,.8))
  assert.equal(left.held,false)
  assert.equal(right.held,true)
  assert.equal(right.id,a.id)
})
test('The hand pose recognizer accepts a bent hand and does not require all four fingertips visible',()=>{
  const h=cup()
  h[20]=palm()[20]
  const filter=new GestureFilter()
  assert.equal(palmMeasure(filter.update([h],16/9,0)[0],16/9).posture,'cupped')
})
const act=(m,s,z)=>m.dab(s,s.normal.clone().multiplyScalar(z),.04)
test('An idle palm makes no changes, a press flattens and the same hand can pull outward',()=>{
  const m=clay('cube'),s=grip(m),original=pick(m).point.z
  assert.equal(act(m,s,0),false)
  act(m,s,-.22);m.update()
  assert.ok(pick(m).point.z<original-.12)
  const steady=m.data.positions.slice()
  for(let i=0;i<12;i++) assert.equal(act(m,s,0),false)
  assert.deepEqual(m.data.positions,steady)
  act(m,s,.55);m.update()
  assert.ok(pick(m).point.z>original+.27)
  assert.ok(pick(m,0,.22).point.z>pick(m,.22,0).point.z)
})
for(const sign of [-1,1]) test('Two palms can press or stretch at two distinct points, sign '+sign,()=>{
  const m=clay('cube'),a=grip(m,-.5),b=grip(m,.5),flat=pick(m).point.z
  const p=m.data.positions,base=p.slice()
  act(m,a,0);act(m,b,0)
  act(m,a,.23*sign);act(m,b,.23*sign)
  m.update()
  for(const x of [-.5,.5]) assert.ok((pick(m,x).point.z-flat)*sign>.15)
  for(let i=0;i<p.length;i+=3) if(base[i+2]<0||Math.abs(base[i+1])>.9){
    assert.equal(p[i],base[i]);assert.equal(p[i+1],base[i+1]);assert.equal(p[i+2],base[i+2])
  }
})
test('Two hands may act on different axes. Releasing the left cannot erase its edit or end the right',()=>{
  const m=clay(),left=grip(m,-.6,.16),right=grip(m,.55,-.24)
  const beforeLeft=left.point.z,beforeRight=right.point.z
  act(m,left,0);act(m,right,0)
  act(m,left,-.22);act(m,right,.16)
  m.update()
  const afterLeft=pick(m,-.6,.16).point.z
  assert.ok(afterLeft<beforeLeft-.1)
  assert.ok(pick(m,.55,-.24).point.z>beforeRight+.1)
  act(m,right,.21);m.update()
  assert.equal(afterLeft,pick(m,-.6,.16).point.z)
  assert.ok(pick(m,.55,-.24).point.z>beforeRight+.22)
})
test('Dragging a held palm past the silhouette can stretch the outline',()=>{
  const m=clay(),s=grip(m,.97,.32)
  assert.equal(pick(m,1.24,.4),undefined)
  m.dab(s,new Vector3(.38,.14,0),.04);m.update()
  assert.ok(pick(m,1.24,.4))
})
test('A long pull below the cat face carries the existing relief without turning the surface over',()=>{
  const m=clay('cat')
  const {positions,indices}=m.data,base=positions.slice()
  const a=new Vector3(),b=new Vector3(),c=new Vector3(),n=new Vector3()
  const normal=(p,i,out)=>{
    a.fromArray(p,3*indices[i]);b.fromArray(p,3*indices[i+1]);c.fromArray(p,3*indices[i+2])
    return out.crossVectors(b.sub(a),c.sub(a))
  }
  const after=new Vector3()
  for(const strength of [.65,1]){
    positions.set(base)
    const s={...grip(m,0,-.35),radius:.61,strength},origin=s.point.clone()
    act(m,s,1.4*s.radius)
    assert.ok(s.point.distanceTo(origin)>s.radius)
    for(let i=0;i<indices.length;i+=3){
      normal(base,i,n)
      if(n.lengthSq()>0) assert.ok(n.dot(normal(positions,i,after))>0)
    }
  }
})
