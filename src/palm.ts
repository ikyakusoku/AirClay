import { Vector3 } from 'three'
import type { Patch } from './knead.ts'

// The same local deformation is evaluated for each contact. There is no
// global cross section, hand count, or distance between the hands here.
function soften(length:number,knee:number,extra:number){
  const d=Math.max(0,length-knee)
  return Math.min(length,knee)+d/(1+d/extra)
}
function pad(q:number){
  return q<1?(1-q)**3*(1+1.6*q):0
}

export function shapePalm(p:Float32Array,patch:Patch,motion:Vector3,r:number,axis?:Vector3){
  const {vertices,rest,last,normal:n,mask,reflected}=patch
  const sign=reflected?-1:1
  const along=axis?.clone()??new Vector3(0,1,0)
  along.x*=sign
  along.addScaledVector(n,-along.dot(n))
  if(along.lengthSq()<.01) along.set(Math.abs(n.x)<.9?1:0,Math.abs(n.x)<.9?0:1,0).cross(n)
  along.normalize()
  const move=motion.clone().divideScalar(r)
  move.x*=sign
  const lift=move.dot(n)
  const depth=lift<0?-soften(-lift,.34,.43):soften(lift,.82,.53)
  const slide=move.addScaledVector(n,-lift)
  const length=slide.length()
  const travel=soften(length,.42,.64)
  if(length) slide.multiplyScalar(travel/length)
  const shear=(1.23+1.42*travel)**2
  const base=(1.16+.49*Math.abs(depth)+.27*travel)**2
  // A ridge already standing in front of the palm must travel with it.
  // max |d pad(t²)/dt| < 1.83. Use a longer falloff in front to keep
  // material ordered along the normal even on a deep pull. The maximum
  // reach (1.35 * 2.1) fits inside the captured 2.85-radius patch.
  const frontBase=Math.max(base,(2.1*depth)**2)
  const load=(1.46+.23*Math.abs(depth))**2
  for(let i=0;i<vertices.length;i++){
    const k=vertices[i]*3,j=i*3
    const x=rest[j]/r,y=rest[j+1]/r,z=rest[j+2]/r
    const a=x*along.x+y*along.y+z*along.z
    const h=x*n.x+y*n.y+z*n.z
    // Orient the contact with the wrist, retaining enough thickness for
    // narrow protrusions. A long pull draws material from a broader base.
    const d2=x*x+y*y+z*z
    const face=Math.max(0,(d2-a*a-h*h)/.86**2+a*a/1.18**2)
    const slip=Math.max(0,1-d2/shear)**2
    const dx=slide.x*slip,dy=slide.y*slip,dz=slide.z*slip
    let height=0
    if(depth>0){
      height=depth*pad(face/base+h*h/(h>0?frontBase:base))
    }else if(depth<0){
      // Flatten the middle and let displaced clay rise around the edge.
      const u=(face+h*h)/load
      if(u<1){
        const high=h<0?Math.exp(.65*h/-depth):1+.52*Math.tanh(1.25*h/-depth)
        height=depth*(1-u)**3*(Math.max(0,1-3.65*u)*high-Math.max(0,3.65*u-1))
      }
    }
    // A shallow hollow and a wave on the leading edge accompany a sideways pull.
    if(travel){
      const back=(x+dx)**2+(y+dy)**2+(z+dz)**2
      const front=(x+dx-slide.x)**2+(y+dy-slide.y)**2+(z+dz-slide.z)**2
      height+=.27*(pad(front/1.46)-pad(back/1.46))/(1+Math.abs(depth))
    }
    const w=mask[i]*r
    const u=w*(dx+n.x*height),v=w*(dy+n.y*height),zMove=w*(dz+n.z*height)
    // Add only this hand's change. Releasing either hand leaves both edits in place.
    p[k]+=u-last[j];p[k+1]+=v-last[j+1];p[k+2]+=zMove-last[j+2]
    last[j]=u;last[j+1]=v;last[j+2]=zMove
  }
  return slide.addScaledVector(n,depth).multiplyScalar(r)
}
