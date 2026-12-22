import test from 'node:test'
import assert from 'node:assert/strict'
import { depthFromScale,GestureFilter,measure,FistOrbit } from '../src/gestures.ts'
import { hand } from './hand.mjs'

test('Closed hands cannot begin a stroke on entry, pinch is debounced and loss disarms',()=>{
  const tracker=new GestureFilter()
  const pose=(time,mode)=>tracker.update([hand(mode)],16/9,time)[0].mode
  assert.equal(pose(0,'pinch'),'hover')
  assert.equal(pose(40,'pinch'),'hover')
  pose(80,'open')
  assert.equal(pose(120,'pinch'),'hover')
  assert.equal(pose(160,'pinch'),'pinch')
  assert.equal(pose(200,'open'),'pinch')
  assert.equal(pose(240,'open'),'hover')
  assert.equal(pose(280,'fist'),'hover')
  assert.equal(pose(320,'fist'),'hover')
  assert.equal(pose(620,'pinch'),'hover')
  assert.equal(pose(660,'pinch'),'hover')
})
test('A bent index and three folded fingers still pinch, including during a drag',()=>{
  const filter=new GestureFilter()
  const pose=(ms,kind)=>filter.update([hand(kind)],16/9,ms)[0]
  pose(0,'open')
  pose(40,'curled-pinch')
  for(const t of [80,120,160,200,240,280]){
    const p=pose(t,t===160?'pinch':'curled-pinch')
    assert.equal(p.mode,'pinch')
    assert.equal(p.grip,'open')
  }
  assert.equal(pose(320,'open').mode,'pinch')
  assert.equal(pose(360,'open').mode,'hover')
})
test('Closing fingers do not shift the aimed point. Tightening holds its pressure on release',()=>{
  const filter=new GestureFilter()
  const pose=(ms,h)=>filter.update([h],16/9,ms)[0]
  const aim=pose(0,hand('open'))
  const folded=hand('pinch')
  folded[8].y+=.05
  folded[4].y+=.05
  folded[4].x+=.025
  pose(40,folded)
  const first=pose(80,folded)
  assert.equal(first.mode,'pinch')
  assert.equal(first.y,aim.y)
  assert.ok(first.compression<.5)
  const firm=pose(120,hand('pinch'))
  assert.ok(firm.compression>.9)
  assert.equal(firm.x,aim.x)
  assert.equal(firm.y,aim.y)
  const released=pose(160,hand('open'))
  assert.equal(released.compression,firm.compression)
  assert.equal(released.x,firm.x)
  assert.equal(pose(200,hand('open')).compression,0)
})
test('A missed tracking frame cannot teleport a held grip',()=>{
  const filter=new GestureFilter()
  const pose=(ms,h)=>filter.update(h?[h]:[],16/9,ms)[0]
  pose(0,hand('open'))
  pose(40,hand('pinch'))
  const held=pose(80,hand('pinch'))
  pose(120)
  const resumed=pose(160,hand('pinch',.56))
  assert.equal(held.x,resumed.x)
  assert.ok(pose(200,hand('pinch',.59)).x<resumed.x)
})
function setup(){
  const filter=new GestureFilter(),orbit=new FistOrbit()
  return (t,...hands)=>orbit.update(filter.update(hands,16/9,t),t)
}
for(const side of [0,1]) test('Fist on side '+side+' allows immediate, continuous free-hand orbit',()=>{
  const frame=setup()
  const pair=(time,x=.7,y=.35,key=.25)=>{
    const hands=[hand('fist',key),hand('open',x,y)]
    if((time%80===0)===Boolean(side)) hands.reverse()
    return frame(time,...hands)
  }
  assert.equal(pair(0).dx,0)
  assert.ok(pair(40,.66).dx>0) // no dwell
  assert.ok(pair(80,.62).dx>0)
  assert.ok(pair(120,.65).dx<0) // reverse immediately
  assert.ok(pair(160,.65,.40,.2).dy>0)
  assert.ok(pair(200,.65,.35,.25).dy<0)
  for(let i=1;i<=60;i++) {
    const dx=pair(200+40*i,.65-i*.002,.35).dx
    assert.ok(dx>0,'a slow drag should not need re-arming')
  }
})
test('Fist motion alone never turns, release stops, and swapping hands rebases',()=>{
  const frame=setup(),other=hand('open',.68)
  frame(0,hand('fist',.23),other)
  assert.equal(frame(40,hand('fist',.34),other).dx,0)
  assert.equal(frame(80,hand('open',.34),hand('open',.60)),undefined)
  assert.equal(frame(120,hand('open',.34),hand('fist',.60)).dx,0)
  assert.ok(frame(160,hand('open',.28),hand('fist',.60)).dx>0)
})
test('Tracking gaps freeze then rebase without another wait or sudden jump',()=>{
  const frame=setup(),f=hand('fist',.23)
  frame(0,f,hand('open',.64))
  assert.ok(frame(40,f,hand('open',.69)).dx<0)
  assert.equal(frame(80,f).tracking,false)
  assert.equal(frame(160,f,hand('open',.56)).dx,0)
  assert.ok(frame(200,f,hand('open',.61)).dx<0)
  assert.equal(frame(240,hand('open',.65)).tracking,false)
  assert.equal(frame(280,f,hand('open',.72)).dx,0)
  assert.ok(frame(320,f,hand('open',.67)).dx>0)
  assert.equal(frame(600,hand('open',.64)),undefined)
})
test('A tucked thumb over the knuckles can be a fist, not a curled pinch',()=>{
  const fist=hand('fist')
  fist[4]={...fist[8],x:fist[8].x+.02}
  assert.equal(measure(fist,16/9,'hover').grip,'closed')
  assert.equal(measure(hand('curled-pinch'),16/9,'hover').detected,'pinch')
})
test('Single-handed motion, two open palms and pinching cannot arm rotation',()=>{
  for(const pair of [['palm'],['fist'],['curled-pinch'],['palm','palm'],['fist','fist'],['pinch','pinch'],['curled-pinch','palm'],['curled-pinch','fist']]){
    const f=new GestureFilter(),o=new FistOrbit()
    for(let t=0;t<1000;t+=40){
      const poses=f.update(pair.map((kind,i)=>hand(kind,.22+.4*i+t*.0001)),16/9,t)
      assert.equal(o.update(poses,t),undefined)
    }
  }
})
test('Tracking IDs follow wrists across reordered detections and mirror finger motion',()=>{
  const filter=new GestureFilter()
  const left=hand('open',.28),right=hand('open',.74)
  const a=filter.update([left,right],1,0),b=filter.update([right,left],1,40)
  assert.equal(a[0].id,b[1].id)
  assert.ok(a[0].x>a[1].x)
  assert.deepEqual(filter.update([],1,60),[])
})
test('Pinch thresholds are relative to palm scale. Depth has a dead zone and a hard limit',()=>{
  const small=hand('pinch').map(p=>({...p,x:p.x*.5,y:p.y*.5}))
  assert.equal(measure(small,1.5,'hover').detected,'pinch')
  assert.equal(depthFromScale(1.05,1),0)
  assert.ok(depthFromScale(.8,1)<0)
  assert.equal(depthFromScale(2,1),.7)
})
