import type {Pose} from './gestures.ts'

type Posture='straight'|'cupped'|'fist'|'between'
export type HandPad={
  id:number
  x:number
  y:number
  angle:number
  held:boolean
  armed:boolean
  // Signed depth in units of the palm brush radius. Positive lifts clay.
  depth:number
}

const clamp=(x:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,x))

// Palm position and distance come only from the wrist and metacarpals.
// Finger flexion is a separate switch. A depth estimate can NEVER keep a
// hand attached after the user straightens the fingers.
export function palmMeasure(pose:Pose,aspect:number){
  const h=pose.points,w=h[0]
  const vec=(a:number,b:number)=>[(h[b].x-h[a].x)*aspect,h[b].y-h[a].y,
    ((h[b].z||0)-(h[a].z||0))*aspect]
  const len=(a:number,b:number)=>Math.hypot(...vec(a,b))
  const dot=(a:number[],b:number[])=>(a[0]*b[0]+a[1]*b[1]+a[2]*b[2])/
    Math.max(.000001,Math.hypot(...a)*Math.hypot(...b))
  const size=.25*len(0,5)+.32*len(0,9)+.22*len(0,13)+.21*len(5,17)
  const dx=(w.x-(h[5].x+2*h[9].x+h[13].x)/4)*aspect
  const dy=(h[5].y+2*h[9].y+h[13].y)/4-w.y
  let curled=0,straight=0,tucked=0
  for(const mcp of [5,9,13,17]){
    const pip=mcp+1,tip=mcp+3
    const bend=dot(vec(mcp,pip),vec(pip,tip))
    const forward=dot(vec(0,mcp),vec(mcp,tip))
    const reach=len(mcp,tip)/size
    if(bend>.81&&forward>.33&&reach>.43) straight++
    if(bend<.70||forward<.15||reach<.36) curled++
    if(reach<.48&&len(0,tip)<len(0,mcp)*1.12) tucked++
  }
  const posture:Posture=straight>=3?'straight':
    tucked>=3&&pose.grip==='closed'?'fist':curled>=3?'cupped':'between'
  return {u:clamp(.5+pose.palm.x/aspect*1.05,0,1),v:clamp(.5+(pose.palm.y-.575)*1.3,0,1),
    angle:Math.atan2(dx,-dy),size,posture}
}

interface Track extends HandPad {
  base:number
  size:number
  last:number
  votes:number
}
export class PalmTracker {
  private tracks=new Map<number,Track>()
  reset(){this.tracks.clear()}
  update(poses:Pose[],aspect:number,width:number,height:number,now:number):HandPad[]{
    const pads:HandPad[]=[]
    for(const id of this.tracks.keys()){
      if(!poses.some(p=>p.id===id)) this.tracks.delete(id)
    }
    for(const pose of poses){
      const {u,v,angle,size,posture}=palmMeasure(pose,aspect)
      const x=u*width,y=v*height,id=pose.id
      if(size<.04){this.tracks.delete(id);continue}
      let t=this.tracks.get(id)
      if(!t||now-t.last>250){
        t={id,x,y,angle,size,base:size,depth:0,held:false,armed:false,last:now,votes:0}
        this.tracks.set(id,t)
      }
      const dt=clamp(now-t.last,1,110)
      t.last=now
      const d=Math.hypot(x-t.x,y-t.y)
      if(d>2&&!(t.held&&posture==='between')){
        const mix=(1-2/d)*(1-Math.exp(-dt/(d>18?22:52)))
        t.x+=mix*(x-t.x)
        t.y+=mix*(y-t.y)
      }
      t.angle+=Math.atan2(Math.sin(angle-t.angle),Math.cos(angle-t.angle))*(1-Math.exp(-dt/72))
      if(posture==='straight'){
        // Release on the first clear open frame. No motion, timer or
        // particular distance from the lens is required.
        t.armed=true
        t.held=false
        t.votes=0
        t.depth=0
      }else if(t.held){
        // Freeze the shape while the fingers are opening. Ignore small
        // apparent changes in hand size from tracking noise.
        if(posture==='cupped'||posture==='fist'){
          t.size+=(size-t.size)*(1-Math.exp(-dt/48))
          const z=Math.log(t.base/t.size)
          const target=Math.sign(z)*clamp((Math.abs(z)-.026)*4.4,0,1.4)
          if(Math.abs(t.depth-target)>.014) t.depth=target
        }
      }else{
        t.votes=posture==='cupped'&&t.armed?t.votes+1:0
        if(t.votes>=2){
          t.held=true
          t.size=t.base=size
          t.depth=0
        }
      }
      pads.push({id,x:t.x,y:t.y,angle:t.angle,held:t.held,armed:t.armed,depth:t.depth})
    }
    return pads
  }
}
