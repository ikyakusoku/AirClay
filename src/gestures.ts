export interface Landmark { x:number; y:number; z:number }
export type HandMode='hover'|'pinch'
interface Palm { x:number; y:number }
type Grip='closed'|'partial'|'open'
export interface Pose {
  id:number
  x:number
  y:number
  size:number
  mode:HandMode
  points:Landmark[]
  palm:Palm
  grip:Grip
  closing:boolean
  compression:number
  axis:Palm
}
interface Track {
  id:number
  x:number; y:number; size:number
  mode:HandMode
  points:Landmark[]
  last:number
  armed:boolean
  candidate:HandMode
  votes:number
  ratio:number
  lockingUntil:number
  axis:Palm
  compression:number
  held?:{target:Palm;handle:Palm;palm:Palm}
  missing?:boolean
}

const mix=(a:number,b:number,t:number)=>a+(b-a)*t
const bound=(t:number)=>Math.max(.012,Math.min(.988,t))
const lostAfterMs=230

// All lengths are in units of image height. The finger tip locates a brush,
// while view movement uses only the wrist and knuckles, independent of the tips.
export function measure(points:Landmark[],aspect:number,mode:HandMode) {
  const d=(a:number,b:number)=>Math.hypot((points[a].x-points[b].x)*aspect,points[a].y-points[b].y)
  const size=Math.max(.001,.62*d(0,9)+.38*d(5,17))
  const ratio=d(4,8)/size
  const bent=(tip:number)=>d(0,tip)<1.035*d(0,tip-2) && d(tip,tip-3)<.74*size
  const curled=[12,16,20].filter(bent).length
  // A pinch can fold the other three fingers. Require the index itself to
  // return to the palm. A thumb crossing over a tightly closed fist may
  // overlap the index in the image, so check the tucked fingertips too.
  const tucked=bent(8)&&d(0,8)<1.16*d(0,5)
  const compact=tucked&&curled===3&&d(8,5)<.48*size&&d(4,9)<.65*size
  const closeTips=ratio<(mode==='pinch' ? .52 : .34)
  const detected:HandMode=closeTips&&(!compact||mode==='pinch')?'pinch':'hover'
  const grip:Grip=detected==='pinch'?'open':
    tucked&&curled>=2?'closed':curled>=2&&d(8,5)<.93*size?'partial':'open'
  const center=(axis:'x'|'y')=>(2*points[0][axis]+points[5][axis]+points[9][axis]+
    points[13][axis]+points[17][axis])/6
  const palm={x:(.5-center('x'))*aspect,y:center('y')}
  const tip=points[8],thumb=points[4]
  const axis={x:(thumb.x-tip.x)*aspect,y:tip.y-thumb.y}
  const midpoint={x:.5-(tip.x+thumb.x)*.5,y:(tip.y+thumb.y)*.5}
  const handle={x:midpoint.x*.64+palm.x/aspect*.36,y:midpoint.y*.64+palm.y*.36}
  return {x:bound(.5+(.5-tip.x)*1.44),y:bound(.5+(tip.y-.405)*1.46),
    size,detected,ratio,palm,grip,axis,handle}
}

// Pinches have separate engage/release thresholds and must persist for two
// frames. A newly acquired hand must open first.
export class GestureFilter {
  private tracks=new Map<number,Track>()
  reset() {this.tracks.clear()}
  update(hands:Landmark[][],aspect:number,now:number):Pose[] {
    for(const [id,t] of this.tracks) if(now-t.last>lostAfterMs) this.tracks.delete(id)
    const valid=hands.filter(h=>h.length===21 && h.every(p=>Number.isFinite(p.x+p.y))).slice(0,2)
    const links:{id:number,index:number,d:number}[]=[]
    for(const t of this.tracks.values()) valid.forEach((h,index)=>{
      const dx=(t.points[0].x-h[0].x)*aspect,dy=t.points[0].y-h[0].y
      const d=Math.hypot(dx,dy)
      if(d<.36) links.push({id:t.id,index,d})
    })
    const assignments=new Map<number,number>()
    const used=new Set<number>()
    for(const l of links.sort((a,b)=>a.d-b.d)) {
      if(used.has(l.id)||assignments.has(l.index)) continue
      assignments.set(l.index,l.id)
      used.add(l.id)
    }
    for(const t of this.tracks.values()) if(!used.has(t.id)) t.missing=true
    const output:Pose[]=[]
    for(const [index,points] of valid.entries()){
      const id=assignments.get(index)??[0,1].find(i=>!this.tracks.has(i))
      if(id===undefined) continue
      const prev=this.tracks.get(id)
      const m=measure(points,aspect,prev?.mode??'hover')
      if(m.size<.035) continue
      const t:Track=prev??{id,x:m.x,y:m.y,size:m.size,last:now,points,armed:false,
        mode:'hover',candidate:'hover',votes:0,axis:m.axis,ratio:m.ratio,lockingUntil:0,compression:0}
      const elapsed=Math.max(1,now-t.last)
      if(m.grip==='open'&&m.detected==='hover'&&m.ratio>.5) t.armed=true
      t.votes=m.detected===t.candidate?t.votes+1:1
      t.candidate=m.detected
      if(t.votes>=2 && t.armed) t.mode=m.detected
      const follow=(x:number,y:number,noise:number)=>{
        const distance=Math.hypot(x-t.x,y-t.y)
        if(distance<=noise) return
        const speed=Math.min(1,18*distance)
        const blend=(1-Math.exp(-elapsed/(64-speed*46)))*(1-noise/distance)
        t.x=bound(mix(t.x,x,blend))
        t.y=bound(mix(t.y,y,blend))
      }
      if(t.mode==='hover'){
        t.held=undefined
        t.compression=0
        // Keep the last aimed point while the index bends toward the thumb.
        // There is no dwell: a confirmed pinch uses this point immediately.
        if(m.ratio>.66) t.lockingUntil=0
        else if(t.ratio-m.ratio>.075) t.lockingUntil=now+190
        if(m.detected==='hover'&&now>=t.lockingUntil){
          follow(m.x,m.y,0)
          if(m.ratio>.42) t.axis=m.axis
        }
        t.size=m.size
      }else if(m.detected==='pinch'){
        if(!t.held) t.size=m.size
        if(!t.held||t.missing) t.held={target:{x:t.x,y:t.y},handle:m.handle,palm:m.palm}
        // A changing finger gap estimates compression. Latch the peak so
        // relaxing the fingers never pulls the fold flat during release.
        const squeeze=Math.max(0,Math.min(1,(.36-m.ratio)/.26))
        t.compression=Math.max(t.compression,Math.round(squeeze*24)/24)
        const {target,handle,palm}=t.held
        // A closing thumb moves the midpoint even when the hand is still.
        // Use knuckle motion for those frames, and never drag on release.
        if(m.ratio<=.34){
          const stable=Math.min(1,Math.abs(t.ratio-m.ratio)*14)
          target.x+=1.44*mix(m.handle.x-handle.x,(m.palm.x-palm.x)/aspect,stable)
          target.y+=1.46*mix(m.handle.y-handle.y,m.palm.y-palm.y,stable)
          follow(target.x,target.y,.0028)
          if(!t.missing) t.size=mix(t.size,m.size,1-Math.exp(-elapsed/95))
        }
        t.held.handle=m.handle
        t.held.palm=m.palm
      }
      t.missing=false
      t.ratio=m.ratio
      t.points=points
      t.last=now
      this.tracks.set(id,t)
      output.push({id,x:t.x,y:t.y,size:t.size,mode:t.mode,points,palm:m.palm,
        grip:m.grip,closing:m.detected==='pinch',compression:t.compression,axis:t.axis})
    }
    return output
  }
}

export interface OrbitMotion {
  fist:number
  driver:number
  tracking:boolean
  dx:number
  dy:number
}

// Either hand can be the modifier. The other hand supplies the entire drag,
// even while it changes direction or pauses. No stillness timer is involved.
export class FistOrbit {
  private fist?:number
  private anchor?:Palm
  private lastClosed=0
  private lastFrame=0
  reset(){
    this.fist=undefined
    this.anchor=undefined
  }
  update(poses:Pose[],now:number):OrbitMotion|undefined {
    const gap=now-this.lastFrame
    this.lastFrame=now
    if(gap>lostAfterMs||gap<0) this.reset()
    const closed=poses.filter(p=>p.grip==='closed'&&!p.closing&&p.mode==='hover')
    const previous=poses.find(p=>p.id===this.fist)
    if(this.fist!==undefined){
      if(previous?.grip==='open'||(previous?.grip!=='closed'&&now-this.lastClosed>lostAfterMs)){
        this.reset()
      }
    }
    if(this.fist===undefined){
      // Never steal an incipient pinch or an existing sculpt stroke.
      if(poses.length!==2||closed.length!==1||poses.some(p=>p.closing||p.mode==='pinch')) return
      this.fist=closed[0].id
    }
    const key=poses.find(p=>p.id===this.fist)
    if(key?.grip==='closed') this.lastClosed=now
    const driver=poses.find(p=>p.id!==this.fist)
    const frame={fist:this.fist,driver:1-this.fist,tracking:false,dx:0,dy:0}
    // Never integrate a guessed movement. Retain the roles across a short
    // dropout, but rebase on the first fresh observation so it cannot jump.
    if(!key||!driver||driver.grip==='closed'){
      this.anchor=undefined
      return frame
    }
    frame.tracking=true
    const next=driver.palm
    const prev=this.anchor
    if(!prev){ this.anchor=next;return frame }
    const x=next.x-prev.x, y=next.y-prev.y, length=Math.hypot(x,y)
    if(length>.30){this.anchor=next;return frame}
    // A sub-pixel noise radius with accumulated displacement: slow drags
    // still turn the camera and reversal never has to cross a start zone.
    const noise=.0023
    if(length<=noise) return frame
    const k=1-noise/length
    this.anchor={x:prev.x+x*k,y:prev.y+y*k}
    frame.dx=x*k
    frame.dy=y*k
    return frame
  }
}

export function depthFromScale(size:number,base:number) {
  const ratio=Math.log(size/base)
  return Math.sign(ratio)*Math.min(.7,Math.max(0,Math.abs(ratio)-.065)*1.85)
}
