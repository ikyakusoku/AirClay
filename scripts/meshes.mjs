import { mkdirSync, writeFileSync, statSync } from 'node:fs'
import { shapes, handmade } from './shapes.mjs'

// Surface nets. One shared vertex per intersected cell, one quad per crossing edge.
// Precomputing these keeps field evaluation and allocation out of the input loop.
function mesh(field, step) {
  const n = 2*Math.ceil(1.575/step)+1, plane=n*n, origin=(n-1)*.5-.037
  const grid = new Float32Array(n**3), vertices=new Int32Array(n**3)
  const strides=[1,n,plane]
  const corners=[0,1,n,n+1,plane,plane+1,plane+n,plane+n+1]
  for(let z=0,i=0;z<n;z++) for(let y=0;y<n;y++) for(let x=0;x<n;x++) {
    grid[i++]=field((x-origin)*step,(y-origin)*step,(z-origin)*step)
  }
  // Eliminate checkerboard signs across a cell face. Otherwise two quads
  // can cross at a single non-manifold edge in the narrowest incisions.
  for(let pass=0;pass<5;pass++){
    let changes=0
    for(let i=0;i<grid.length-plane-n-1;i++) {
      if(Math.abs(grid[i])>step*2) continue
      for(let j=0;j<3;j++){
        const u=strides[j], v=strides[(j+1)%3]
        if((grid[i]<0)===(grid[i+u]<0) || (grid[i]<0)===(grid[i+v]<0)
          || (grid[i]<0)!==(grid[i+u+v]<0)) continue
        const p=grid[i]<0?i+u:i, q=grid[i]<0?i+v:i+u+v
        grid[grid[p]<grid[q]?p:q]=-step*.08
        changes++
      }
    }
    if(!changes) break
  }
  const coords=[], indices=[], occlusion=[]
  const probe=[.022,.041,.073,.132,.247,.48,.88]
  for(let z=0;z<n-1;z++) for(let y=0;y<n-1;y++) for(let x=0;x<n-1;x++) {
    const i=x+y*n+z*plane
    let mask=0
    for(let c=0;c<8;c++) if(grid[i+corners[c]]<0) mask|=1<<c
    if(mask===0 || mask===255) continue
    let px=0, py=0, pz=0, count=0
    for(let j=0;j<3;j++){
      const bit=1<<j
      for(let c=0;c<8;c++){
        if((c&bit) || ((mask>>c)^(mask>>(c+bit)))%2===0) continue
        const v=grid[i+corners[c]]
        const t=v/(v-grid[i+corners[c]+strides[j]])
        px+=(c&1)+(j===0?t:0)
        py+=((c>>1)&1)+(j===1?t:0)
        pz+=(c>>2)+(j===2?t:0)
        count++
      }
    }
    px=(x-origin+px/count)*step
    py=(y-origin+py/count)*step
    pz=(z-origin+pz/count)*step
    const a=vertices[i]=coords.length/3
    coords.push(px,py,pz)
    for(let j=0;j<3;j++){
      if(((mask^(mask>>(1<<j)))&1)===0) continue
      const u=strides[(j+1)%3], v=strides[(j+2)%3]
      const b=vertices[i-u], c=vertices[i-u-v], d=vertices[i-v]
      if(mask&1) indices.push(a,b,c,a,c,d)
      else indices.push(a,d,c,a,c,b)
    }
    // Multi-scale ambient occlusion, attached to the clay like a vertex color.
    const e=step*.58
    let nx=field(px+e,py,pz)-field(px-e,py,pz)
    let ny=field(px,py+e,pz)-field(px,py-e,pz)
    let nz=field(px,py,pz+e)-field(px,py,pz-e)
    const l=Math.hypot(nx,ny,nz)||1
    nx/=l; ny/=l; nz/=l
    let occ=0
    for(const t of probe) {
      const d=field(px+t*nx, py+t*ny,pz+t*nz)
      occ+=Math.max(0,1-d/t-.2)*.182
    }
    occlusion.push(Math.round(255*Math.max(.1,1-occ)))
  }
  const packed=[new Uint32Array([coords.length/3,indices.length]),new Float32Array(coords),
    new Uint32Array(indices),new Uint8Array(occlusion)]
  return Buffer.concat(packed.map(arr=>Buffer.from(arr.buffer)))
}
mkdirSync('public/shapes',{recursive:true})
const lastChange=Math.max(...['scripts/shapes.mjs','scripts/meshes.mjs'].map(p=>statSync(p).mtimeMs))
for(const [name,[field,step]] of Object.entries(shapes)){
  const out='public/shapes/'+name+'.bin'
  if(statSync(out,{throwIfNoEntry:false})?.mtimeMs>=lastChange) continue
  console.time(name)
  const buffer=mesh(handmade(field,name),step)
  writeFileSync(out,buffer)
  console.log(name,buffer.readUInt32LE(0),'vertices ·',buffer.readUInt32LE(4)/3,'faces')
  console.timeEnd(name)
}
