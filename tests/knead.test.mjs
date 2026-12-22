import {readFileSync} from 'node:fs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {Vector3,Ray} from 'three'
import {Clay,unpack} from '../src/clay.ts'

function clay(name='cube') {
  const data=readFileSync('public/shapes/'+name+'.bin')
  return new Clay(unpack(Uint8Array.from(data).buffer,name))
}
const hit=(m,x=0,y=0)=>m.surface.pick(new Ray(new Vector3(x,y,4),new Vector3(0,0,-1)))
const depth=(m,x=0,y=0)=>hit(m,x,y).point.z
const grip=(m,x=0)=>({...hit(m,x),tool:'grab',radius:.4,strength:.65,mirror:false})
const push=(m,s,x,z=0)=>m.dab(s,new Vector3(x,0,z),1/30)

test('A swipe moves clay from the trailing hollow to the crest even on a flat face',()=>{
  const m=clay(),s=grip(m),flat=depth(m)
  push(m,s,.3)
  m.update()
  const hollow=flat-depth(m,-.1),crest=depth(m,.4)-flat
  assert.ok(crest>.08&&hollow>.08)
  assert.ok(Math.abs(hollow-crest)<.02)
  // Integrate height change over the patch in world coordinates.
  let added=0,removed=0
  for(let ix=-20;ix<=20;ix++) for(let iy=-13;iy<=13;iy++){
    const h=depth(m,ix*.04,iy*.04)-flat
    if(h>0) added+=h
    else removed-=h
  }
  assert.ok(Math.abs(added/removed-1)<.08,'the mound should replace the displaced clay')
})
test('Small oscillations never exhaust a grab and a real push leaves a plastic trace on reversal',()=>{
  const m=clay(),s=grip(m),flat=depth(m)
  for(let i=0;i<50;i++) push(m,s,(i%2?1:-1)*3/180)
  m.update()
  assert.ok(Math.abs(depth(m)-flat)<.0001)
  assert.ok(push(m,s,54/180))
  m.update()
  assert.ok(depth(m,.4)-flat>.08)
  push(m,s,-54/180)
  m.update()
  const trace=depth(m,.3)-flat
  assert.ok(trace>.01&&trace<.08)
  push(m,s,-.4)
  m.update()
  assert.ok(depth(m,-.4)>flat)
})
test('Finger closure raises a fold between two compressed shoulders and holds the peak',()=>{
  const m=clay(),s=grip(m),flat=depth(m)
  s.axis=new Vector3(1,0,0)
  s.compression=.4
  push(m,s,0)
  m.update()
  const gentle=depth(m)
  assert.ok(gentle>flat)
  s.compression=1
  push(m,s,0)
  m.update()
  assert.ok(depth(m)>gentle+.025)
  assert.ok(depth(m,0,.16)>depth(m,.16))
  assert.ok(depth(m,-.2)<flat&&depth(m,.2)<flat)
  const pressed=m.data.positions.slice()
  s.compression=.2
  assert.equal(push(m,s,0),false)
  assert.deepEqual(m.data.positions,pressed)
})
test('Opposing grips build a ridge without inverting the centre of the flat face',()=>{
  const m=clay(),left=grip(m,-.45),right=grip(m,.45),flat=depth(m)
  left.compression=right.compression=1
  const normals=m.surface.normals.slice()
  for(let i=0;i<15;i++){
    push(m,left,.0195)
    push(m,right,-.0195)
  }
  m.update()
  assert.ok(depth(m)>flat+.1)
  assert.ok(depth(m,-.5)<flat&&depth(m,.5)<flat)
  for(let i=2;i<normals.length;i+=3) if(normals[i]>.99) assert.ok(m.surface.normals[i]>0)
})
test('Pressing makes a rounded lip, and a long lift has a broad base and a finite height',()=>{
  const m=clay(),s=grip(m),flat=depth(m)
  s.tool='press'
  for(let i=0;i<12;i++) push(m,s,0)
  m.update()
  assert.ok(depth(m)<flat-.06)
  assert.ok(depth(m,.4)>flat+.018&&depth(m,-.4)>flat+.018)
  const other=clay(),g=grip(other)
  push(other,g,0,6)
  other.update()
  const h=depth(other)-flat
  assert.ok(h>g.radius&&h<1.7*g.radius)
  assert.ok(depth(other,.3)-flat>h*.65)
})
test('The final shape of a straight stroke is stable across tracking frame rates',()=>{
  const a=clay('sphere'),b=clay('sphere'),one=grip(a),many=grip(b)
  push(a,one,.33,.08)
  for(let i=0;i<40;i++) push(b,many,.33/40,.08/40)
  assert.ok(a.data.positions.every((x,i)=>Math.abs(x-b.data.positions[i])<.00001))
})
