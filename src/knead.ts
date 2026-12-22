import { Vector3 } from 'three'
import type { Contact } from './clay.ts'

// A compact rounded pad. The profile and its first two derivatives go to
// zero at the edge. q is squared distance / squared radius.
function pad(q:number) {
  return q<1 ? (1-q)**3*(1+2*q) : 0
}

// Opposite signs at the centre and the lip. On a plane the area integral
// is proportional to integral_0^1 (1-q)^3 (1-5q) dq = 0.
export function imprint(q:number) {
  return q<1 ? (1-q)**3*(1-5*q) : 0
}

function soften(x:number,knee:number,extra:number) {
  if(x<=knee) return x
  const d=x-knee
  return knee+d/(1+d/extra)
}

export interface Patch {
  vertices: Uint32Array
  rest: Float32Array
  last: Float32Array
  mask: Float32Array
  normal: Vector3
  reflected: boolean
}

// Freeze the connected neighbourhood at contact. Applying only the change
// in this hand's deformation lets two overlapping grips work on the same mesh.
export function capture(hit:Contact,p:Float32Array,vertices:Uint32Array,
  facing:Float32Array,side:number,r:number,reflected:boolean):Patch {
  const rest=new Float32Array(3*vertices.length),mask=new Float32Array(vertices.length)
  const c=hit.point
  for(let i=0;i<vertices.length;i++){
    const v=vertices[i],k=v*3,j=i*3
    rest[j]=p[k]-c.x
    rest[j+1]=p[k+1]-c.y
    rest[j+2]=p[k+2]-c.z
    const seam=side ? Math.min(1,Math.max(0,.5+side*p[k]/(.6*r))) : 1
    mask[i]=facing[v]*seam*seam*(3-2*seam)
  }
  return {vertices,rest,mask,last:new Float32Array(rest.length),normal:hit.normal.clone(),reflected}
}

export interface Grip {
  origin: Vector3
  motion: Vector3
  settled: Vector3
  patches: Patch[]
  squeeze: number
}

// Plastic memory of the push. Below the yield distance small corrections
// and tracking noise are reversible. Once past it part of the displacement
// stays in the clay, even if the hand moves back to the starting point.
export function advance(grip:Grip,delta:Vector3,r:number,strength:number){
  grip.motion.addScaledVector(delta,.45+strength)
  const relative=grip.motion.clone().sub(grip.settled)
  const length=relative.length(),yieldDistance=.34*r
  if(length>yieldDistance) grip.settled.addScaledVector(relative,1-yieldDistance/length)
  return grip.motion.clone().lerp(grip.settled,.43)
}

export function knead(p:Float32Array,patch:Patch,motion:Vector3,r:number,
                      squeeze:number,axis:Vector3|undefined) {
  const {normal:n,rest,last,vertices,mask,reflected}=patch
  // All distances below are in brush radii. Separate motion through the
  // surface from motion along it. Fingers can slide over the skin of clay.
  const sign=reflected ? -1 : 1
  const drag=new Vector3(sign*motion.x,motion.y,motion.z).divideScalar(r)
  const lift=drag.dot(n)
  const tangent=drag.addScaledVector(n,-lift)
  const length=tangent.length()
  // Sliding across a convex surface from the side includes a small inward
  // component. Keep it from digging a hole in the wave being pushed ahead.
  const inward=lift<0 ? -lift*lift*lift/(lift*lift+length*length) : 0
  const depth=lift<0 ? -soften(inward,.32,.44) : soften(lift,.62,1.04)
  const travel=soften(length,.85,1.05)
  if(length) tangent.multiplyScalar(travel/length)
  const slide=soften(length,.32,.36)
  const shift=travel ? slide/travel : 0
  const tx=tangent.x*shift,ty=tangent.y*shift,tz=tangent.z*shift
  // A long pull recruits a wider base. This keeps the tip round and limits
  // how far the original triangles can stretch on a single pull.
  const base=1.16+.52*Math.abs(depth)+.15*slide
  // Keep lateral strain below one half across a flat patch. Even two
  // opposing drags should move material toward a ridge without crossing.
  const shearRadius2=(1.28+1.62*slide+.35*Math.abs(depth))**2
  const lobeRadius2=(1.12+.16*travel)**2
  const scoop=.325/(1+Math.abs(depth))
  const pinch=axis?.clone()??new Vector3(1,0,0)
  pinch.x*=sign
  pinch.addScaledVector(n,-pinch.dot(n)).normalize()
  for(let i=0;i<vertices.length;i++){
    const j=i*3, k=vertices[i]*3
    const x=rest[j]/r,y=rest[j+1]/r,z=rest[j+2]/r
    const d2=x*x+y*y+z*z
    const skin=Math.max(0,1-d2/shearRadius2)**2
    const along=x*pinch.x+y*pinch.y+z*pinch.z
    // Opposing fingertips squeeze the sides inward and raise a short fold
    // between them. The shoulders feed the fold as the grip closes.
    const close=-.21*squeeze*along*pad(d2/1.20)
    const dx=skin*tx+close*pinch.x,dy=skin*ty+close*pinch.y,dz=skin*tz+close*pinch.z
    const a=x+dx,b=y+dy,c=z+dz
    const behind=(a*a+b*b+c*c)/lobeRadius2
    const ahead=((a-tangent.x)**2+(b-tangent.y)**2+(c-tangent.z)**2)/lobeRadius2
    // Two equal-volume pads transfer material from the trailing hollow
    // into a broad wave in front. Evaluate them AFTER the tangential slip.
    let height=scoop*(pad(ahead)-pad(behind))
    if(depth<0) height+=depth*imprint(ahead*.55)
    else height+=depth*pad(d2/(base*base))
    if(squeeze) height+=.24*squeeze*imprint((d2+1.3*along*along)/1.65)/(1+4*travel*travel+depth*depth)
    const w=mask[i]*r
    const u=w*(dx+n.x*height),v=w*(dy+n.y*height),h=w*(dz+n.z*height)
    p[k]+=u-last[j];p[k+1]+=v-last[j+1];p[k+2]+=h-last[j+2]
    last[j]=u;last[j+1]=v;last[j+2]=h
  }
  return new Vector3(tx,ty,tz).addScaledVector(n,depth).multiplyScalar(r)
}
