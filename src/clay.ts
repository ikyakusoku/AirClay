import { BufferGeometry, BufferAttribute, DynamicDrawUsage, Vector3 } from 'three'
import { Surface } from './surface.ts'
import { advance, capture, imprint, knead, type Grip } from './knead.ts'
import { shapePalm } from './palm.ts'

export type Brush = 'palm' | 'grab' | 'build' | 'press' | 'smooth' | 'pinch'
export type Tool = Brush | 'orbit'
export interface ClayData {
  shape: string
  positions: Float32Array
  indices: Uint32Array
  shade: Uint8Array
  original?: Float32Array
}
export interface Contact {
  point: Vector3
  normal: Vector3
  vertex: number
}
export interface Stroke extends Contact {
  tool: Brush
  radius: number
  strength: number
  mirror: boolean
  compression?: number
  axis?: Vector3
  spent?: Float32Array
}

export function unpack(buffer: ArrayBuffer, shape: string): ClayData {
  const [n,m]=new Uint32Array(buffer,0,2)
  if(8+13*n+4*m!==buffer.byteLength || m%3 || !n) throw Error('泥坯数据不完整')
  return {
    shape, positions:new Float32Array(buffer,8,3*n).slice(),
    indices:new Uint32Array(buffer,8+12*n,m), shade:new Uint8Array(buffer,8+12*n+4*m,n)
  }
}
export async function preset(shape: string) {
  const res=await fetch('./shapes/'+shape+'.bin')
  if(!res.ok) throw Error('无法载入泥坯')
  return unpack(await res.arrayBuffer(),shape)
}

export function geometryOf(data: ClayData,normals?: Float32Array) {
  const geometry=new BufferGeometry()
  geometry.setAttribute('position',new BufferAttribute(data.positions,3).setUsage(DynamicDrawUsage))
  geometry.setAttribute('shade',new BufferAttribute(data.shade,1,true))
  geometry.setIndex(new BufferAttribute(data.indices,1))
  if(normals) geometry.setAttribute('normal',new BufferAttribute(normals,3).setUsage(DynamicDrawUsage))
  else geometry.computeVertexNormals()
  geometry.computeBoundingSphere()
  return geometry
}

// A position snapshot shares the immutable topology and occlusion data.
export function snapshot(data: ClayData): ClayData {
  return {...data, positions:data.positions.slice()}
}

export class History {
  past: ClayData[]=[]
  future: ClayData[]=[]
  push(data: ClayData) {
    this.future.length=0
    this.past.push(data)
    if(this.past.length>25) this.past.shift()
  }
  step(current: ClayData, redo: boolean) {
    const [from,to]=redo?[this.future,this.past]:[this.past,this.future]
    const next=from.pop()
    if(next) to.push(current)
    return next
  }
}

// Build a compressed adjacency list once. Both sides of each triangle edge
// are kept so open surfaces (imported scans) have symmetric neighborhoods.
function neighbors(n: number, triangles: Uint32Array) {
  const offsets=new Uint32Array(n+1), edges=new Uint32Array(triangles.length*2)
  for(const v of triangles) offsets[v+1]+=2
  for(let i=1;i<=n;i++) offsets[i]+=offsets[i-1]
  const cursor=offsets.slice()
  for(let i=0;i<triangles.length;i+=3) {
    for(let j=0;j<3;j++) {
      const v=triangles[i+j]
      edges[cursor[v]++]=triangles[i+(j+1)%3]
      edges[cursor[v]++]=triangles[i+(j+2)%3]
    }
  }
  return {offsets,edges}
}

export class Clay {
  data: ClayData
  geometry: BufferGeometry
  surface: Surface
  private offsets: Uint32Array
  private edges: Uint32Array
  private seen: Uint32Array
  private queue: Uint32Array
  private scratch: Float32Array
  private weight: Float32Array
  private epoch=0
  private grips=new WeakMap<Stroke,Grip>()

  constructor(data: ClayData) {
    this.data=data
    this.surface=new Surface(data)
    this.geometry=geometryOf(data,this.surface.normals)
    const n=data.positions.length/3, adj=neighbors(n,data.indices)
    this.edges=adj.edges
    this.offsets=adj.offsets
    this.seen=new Uint32Array(n)
    this.queue=new Uint32Array(n)
    this.weight=new Float32Array(n)
    this.scratch=new Float32Array(n*3)
  }
  update() {
    this.geometry.attributes.position.needsUpdate=true
    this.surface.update()
    this.geometry.attributes.normal.needsUpdate=true
  }
  private nearest(point: Vector3,r: number) {
    const p=this.data.positions
    let best=r*r, index=-1
    for(let j=0;j<p.length;j+=3) {
      const d=(p[j]-point.x)**2+(p[j+1]-point.y)**2+(p[j+2]-point.z)**2
      if(d<best){ index=j/3; best=d }
    }
    return index
  }
  // Flood only the connected patch within the brush sphere. A nearby tail
  // or the far wall of a pot should stay still even with a large brush.
  private select(hit: Contact,r: number,maskOnly=false,volume=false) {
    const {queue,seen,offsets,edges,weight}=this, p=this.data.positions
    const normals=this.geometry.attributes.normal.array, {point:c,normal:n}=hit
    const visit=++this.epoch
    let end=0, count=0
    if(hit.vertex<0) return 0
    const j=hit.vertex*3
    const direction=normals[j]*n.x+normals[j+1]*n.y+normals[j+2]*n.z<0?-1:1
    queue[end++]=hit.vertex
    seen[hit.vertex]=visit
    for(let i=0;i<end;i++){
      const v=queue[i], k=3*v
      const d=((p[k]-c.x)**2+(p[k+1]-c.y)**2+(p[k+2]-c.z)**2)/(r*r)
      const facing=direction*(normals[k]*n.x+normals[k+1]*n.y+normals[k+2]*n.z)
      if(d>=1 || (!volume&&facing<-.48)) continue
      queue[count++]=v
      const f=Math.min(1,(facing+.48)*1.82)
      weight[v]=volume?1:(maskOnly?1:(1-d)**2)*f*f*(3-2*f)
      for(let j=offsets[v];j<offsets[v+1];j++){
        const w=edges[j]
        if(seen[w]!==visit){ seen[w]=visit; queue[end++]=w }
      }
    }
    return count
  }
  private grip(stroke:Stroke,delta:Vector3) {
    const {radius:r,point,normal,mirror,strength}=stroke
    const compression=(stroke.compression??0)*strength
    let grip=this.grips.get(stroke)
    const still=delta.lengthSq()<1e-12 && compression<=(grip?.squeeze??0)
    if(still&&(grip||stroke.tool!=='palm')) return false
    const p=this.data.positions
    if(!grip){
      const side=mirror?(point.x<0?-1:1):0
      const patch=(hit:Contact,reflected:boolean)=>{
        const palm=stroke.tool==='palm'
        // A palm moves fine folds together as a soft volume. A normal cut-off
        // at each crease would leave the back edge of a fold behind.
        const count=this.select(hit,(palm?2.85:3.85)*r,true,palm)
        return capture(hit,p,this.queue.slice(0,count),this.weight,reflected?-side:side,r,reflected)
      }
      const first=patch(stroke,false)
      if(!first.vertices.length) return false
      const patches=[first]
      if(mirror){
        const c=new Vector3(-point.x,point.y,point.z)
        const vertex=this.nearest(c,r)
        if(vertex>=0) patches.push(patch({point:c,normal:new Vector3(-normal.x,normal.y,normal.z),vertex},true))
      }
      grip={origin:point.clone(),motion:new Vector3(),settled:new Vector3(),squeeze:0,patches}
      this.grips.set(stroke,grip)
    }
    if(still) return false
    const motion=stroke.tool==='palm' ? grip.motion.addScaledVector(delta,.22+1.2*strength)
      : advance(grip,delta,r,strength)
    // The pressure already applied survives small changes to the finger gap.
    grip.squeeze=Math.max(grip.squeeze,compression)
    for(const patch of grip.patches){
      const displacement=stroke.tool==='palm'?shapePalm(p,patch,motion,r,stroke.axis):
        knead(p,patch,motion,r,grip.squeeze,stroke.axis)
      if(!patch.reflected) point.copy(grip.origin).add(displacement)
    }
    return true
  }
  private apply(hit: Contact,stroke: Stroke,amount: number,side: number) {
    const {tool,radius:r,mirror}=stroke
    const support=tool==='press'?1.6*r:r
    const count=this.select(hit,support,tool==='press')
    if(!count) return false
    const {queue,weight,offsets,edges,scratch}=this, p=this.data.positions
    const {point:c,normal:n}=hit
    // Local resistance increases during a sustained press. Moving onto fresh
    // clay still acts at full strength. Releasing resets this stroke's budget.
    const limit=tool==='pinch'?1.55:tool==='smooth'?48:.62
    const spent=stroke.spent??=new Float32Array(weight.length)
    for(let i=0;i<count;i++) {
      const v=queue[i], k=3*v
      let dx=0,dy=0,dz=0
      let w=weight[v]
      if(tool==='smooth'){
        const end=offsets[v+1], num=end-offsets[v]
        for(let j=offsets[v];j<end;j++){
          const a=3*edges[j]
          dx+=p[a];dy+=p[a+1];dz+=p[a+2]
        }
        dx=(dx/num-p[k])*amount
        dy=(dy/num-p[k+1])*amount
        dz=(dz/num-p[k+2])*amount
      } else if(tool==='pinch'){
        const x=c.x-p[k],y=c.y-p[k+1],z=c.z-p[k+2]
        const along=x*n.x+y*n.y+z*n.z
        const fold=.24*r*(1-3.5*(x*x+y*y+z*z)/(r*r))
        dx=(x+n.x*(fold-along))*amount
        dy=(y+n.y*(fold-along))*amount
        dz=(z+n.z*(fold-along))*amount
      } else {
        const dir=(tool==='press'?-1:1)*r*amount
        dx=n.x*dir;dy=n.y*dir;dz=n.z*dir
      }
      // Split mirrored patches at the midplane, keeping the seam continuous.
      const t=mirror? Math.min(1,Math.max(0,.5+side*p[k]/(.12*r))):1
      let pressure=w
      if(tool==='press'){
        const q=((p[k]-c.x)**2+(p[k+1]-c.y)**2+(p[k+2]-c.z)**2)/(support*support)
        w*=imprint(q)
        pressure*=(1-q)**2
      }
      const resistance=Math.max(0,1-spent[v]/limit)
      w*=resistance
      spent[v]+=amount*pressure*t*resistance
      scratch[k]=dx*w*t
      scratch[k+1]=dy*w*t
      scratch[k+2]=dz*w*t
    }
    for(let i=0;i<count;i++) {
      const k=queue[i]*3
      p[k]+=scratch[k]; p[k+1]+=scratch[k+1]; p[k+2]+=scratch[k+2]
    }
    return true
  }
  dab(stroke: Stroke,delta: Vector3,seconds: number) {
    const {tool,radius:r,strength,point,normal,mirror}=stroke
    if(tool==='grab'||tool==='palm') return this.grip(stroke,delta)
    const side=point.x<0?-1:1
    const time=Math.min(seconds,.065)*strength
    const amount=tool==='smooth'?Math.min(.92,time*32):tool==='pinch'?time*3.6:time*1.24
    const reflected=new Vector3(-point.x,point.y,point.z)
    const other=mirror?this.nearest(reflected,r):-1
    const changed=this.apply(stroke,stroke,amount,side)
    if(other>=0) {
      const hit={point:reflected,normal:new Vector3(-normal.x,normal.y,normal.z),vertex:other}
      return this.apply(hit,stroke,amount,-side)||changed
    }
    return changed
  }
}
