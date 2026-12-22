import { Box3, Ray, Vector3 } from 'three'
import type { ClayData, Contact } from './clay.ts'

// Consecutive triangles in surface-net output are spatially coherent. AABB
// blocks reject empty regions of the mesh before testing individual faces.
// Imported meshes need not have any particular ordering for correctness.
const block=96*3
export class Surface {
  private boxes:Box3[]
  private data:ClayData
  normals:Float32Array
  constructor(data:ClayData) {
    this.data=data
    this.boxes=Array.from({length:Math.ceil(data.indices.length/block)},()=>new Box3())
    this.normals=new Float32Array(data.positions.length)
    this.update()
  }
  update(){
    const {indices:f,positions:p}=this.data,n=this.normals
    n.fill(0)
    for(let j=0;j<this.boxes.length;j++){
      let lx=Infinity,ly=Infinity,lz=Infinity,hx=-Infinity,hy=-Infinity,hz=-Infinity
      const end=Math.min(f.length,(j+1)*block)
      for(let i=j*block;i<end;i+=3){
        const a=3*f[i],b=3*f[i+1],c=3*f[i+2]
        const x=p[a],y=p[a+1],z=p[a+2]
        const bx=p[b],by=p[b+1],bz=p[b+2],cx=p[c],cy=p[c+1],cz=p[c+2]
        lx=Math.min(lx,x,bx,cx);ly=Math.min(ly,y,by,cy);lz=Math.min(lz,z,bz,cz)
        hx=Math.max(hx,x,bx,cx);hy=Math.max(hy,y,by,cy);hz=Math.max(hz,z,bz,cz)
        const nx=(by-y)*(cz-z)-(bz-z)*(cy-y)
        const ny=(bz-z)*(cx-x)-(bx-x)*(cz-z)
        const nz=(bx-x)*(cy-y)-(by-y)*(cx-x)
        n[a]+=nx;n[a+1]+=ny;n[a+2]+=nz
        n[b]+=nx;n[b+1]+=ny;n[b+2]+=nz
        n[c]+=nx;n[c+1]+=ny;n[c+2]+=nz
      }
      const box=this.boxes[j]
      box.min.set(lx,ly,lz);box.max.set(hx,hy,hz)
    }
    for(let i=0;i<n.length;i+=3) {
      const inv=1/(Math.sqrt(n[i]*n[i]+n[i+1]*n[i+1]+n[i+2]*n[i+2])||1)
      n[i]*=inv;n[i+1]*=inv;n[i+2]*=inv
    }
  }
  pick(ray:Ray):Contact|undefined {
    const {indices:f,positions:p}=this.data
    const a=new Vector3(),b=new Vector3(),c=new Vector3(),hit=new Vector3()
    let closest=Infinity,vertex=-1
    const point=new Vector3(),normal=new Vector3()
    for(let j=0;j<this.boxes.length;j++){
      if(!ray.intersectsBox(this.boxes[j])) continue
      const end=Math.min(f.length,(j+1)*block)
      for(let i=j*block;i<end;i+=3){
        a.fromArray(p,3*f[i]);b.fromArray(p,3*f[i+1]);c.fromArray(p,3*f[i+2])
        if(!ray.intersectTriangle(a,b,c,false,hit)) continue
        const d=ray.origin.distanceToSquared(hit)
        if(d>=closest) continue
        closest=d
        point.copy(hit)
        const da=a.distanceToSquared(hit),db=b.distanceToSquared(hit),dc=c.distanceToSquared(hit)
        vertex=da<db?(da<dc?f[i]:f[i+2]):(db<dc?f[i+1]:f[i+2])
        normal.fromArray(this.normals,3*vertex)
        if(normal.dot(ray.direction)>0) normal.negate()
      }
    }
    return vertex<0?undefined:{vertex,point,normal}
  }
}
