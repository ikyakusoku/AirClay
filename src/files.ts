import { BufferAttribute, BufferGeometry, Mesh, MeshStandardMaterial } from 'three'
import type { ClayData } from './clay.ts'

export interface Saved { data:ClayData; name:string; color:string }
let connection:Promise<IDBDatabase>|undefined
function database() {
  return connection??=new Promise<IDBDatabase>((resolve,reject)=>{
    const open=indexedDB.open('airclay',1)
    open.onupgradeneeded=()=>open.result.createObjectStore('studio')
    open.onerror=()=>reject(open.error)
    open.onsuccess=()=>resolve(open.result)
  })
}
export async function load():Promise<Saved|undefined>{
  const db=await database()
  return new Promise((resolve,reject)=>{
    const req=db.transaction('studio').objectStore('studio').get('current')
    req.onsuccess=()=>resolve(req.result)
    req.onerror=()=>reject(req.error)
  })
}
export async function save(project:Saved):Promise<void>{
  const db=await database()
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('studio','readwrite')
    tx.oncomplete=()=>resolve()
    tx.onabort=()=>reject(tx.error)
    tx.objectStore('studio').put(project,'current')
    tx.commit?.()
  })
}

export async function downloadModel(project:Saved,format:string) {
  // Only the sculpt belongs in the file. No ground, helpers or view rotations.
  const {data,name,color}=project
  const geometry=new BufferGeometry()
  geometry.setAttribute('position',new BufferAttribute(data.positions.slice(),3))
  geometry.setIndex(new BufferAttribute(data.indices,1))
  geometry.computeVertexNormals()
  const mesh=new Mesh(geometry,new MeshStandardMaterial({color,roughness:.91}))
  mesh.name='AirClay'
  let bytes:BlobPart
  if(format==='glb'){
    const {GLTFExporter}=await import('three/addons/exporters/GLTFExporter.js')
    bytes=await new GLTFExporter().parseAsync(mesh,{binary:true}) as ArrayBuffer
  }else if(format==='obj'){
    const {OBJExporter}=await import('three/addons/exporters/OBJExporter.js')
    bytes=new OBJExporter().parse(mesh)
  }else{
    const {STLExporter}=await import('three/addons/exporters/STLExporter.js')
    bytes=new STLExporter().parse(mesh,{binary:true}).buffer as ArrayBuffer
  }
  geometry.dispose();mesh.material.dispose()
  const url=URL.createObjectURL(new Blob([bytes],{type:'application/octet-stream'}))
  const link=document.createElement('a')
  link.href=url
  link.download=(name.replace(/[\\/:*?"<>|]/g,'_')||'AirClay')+'.'+format
  link.click()
  window.setTimeout(()=>URL.revokeObjectURL(url),15000)
}

export function normalizeMesh(triangles:Float32Array):ClayData {
  if(!triangles.length||triangles.length%9||triangles.length>9*360000)
    throw Error('需要包含三角面的模型，最多支持 36 万个面。')
  const lo=[Infinity,Infinity,Infinity],hi=[-Infinity,-Infinity,-Infinity]
  for(let i=0;i<triangles.length;i++){
    const k=i%3,val=triangles[i]
    lo[k]=Math.min(lo[k],val);hi[k]=Math.max(hi[k],val)
  }
  const size=Math.max(...hi.map((v,i)=>v-lo[i]))
  if(!Number.isFinite(size)||size<1e-10) throw Error('模型坐标或尺寸无效。')
  const points:number[]=[], lookup=new Map<string,number>()
  let faces:number[]=[]
  function getVertex(x:number,y:number,z:number) {
    const key=Math.round(x*1e5)+','+Math.round(y*1e5)+','+Math.round(z*1e5)
    let v=lookup.get(key)
    if(v===undefined){
      v=points.length/3
      points.push(x,y,z)
      lookup.set(key,v)
    }
    return v
  }
  function at(i:number){return (triangles[i]-(lo[i%3]+hi[i%3])*.5)*2.42/size}
  for(let i=0;i<triangles.length;i+=9){
    const a=getVertex(at(i),at(i+1),at(i+2))
    const b=getVertex(at(i+3),at(i+4),at(i+5))
    const c=getVertex(at(i+6),at(i+7),at(i+8))
    if(a!==b&&a!==c&&b!==c) faces.push(a,b,c)
  }
  if(!faces.length) throw Error('没有找到可雕刻的三角面。')
  // Split coarse inputs uniformly. Sharing midpoints avoids cracks at edges.
  const mid=(a:number,b:number)=>getVertex((points[a*3]+points[b*3])/2,
    (points[a*3+1]+points[b*3+1])/2,(points[a*3+2]+points[b*3+2])/2)
  while(faces.length<3*22000){
    const next:number[]=[]
    for(let i=0;i<faces.length;i+=3) {
      const a=faces[i],b=faces[i+1],c=faces[i+2],p=mid(a,b),q=mid(b,c),r=mid(c,a)
      next.push(a,p,r,p,b,q,r,q,c,p,q,r)
    }
    faces=next
  }
  const positions=new Float32Array(points)
  return {shape:'import',positions,indices:new Uint32Array(faces),
    shade:new Uint8Array(positions.length/3).fill(255),original:positions.slice()}
}

export async function importFile(file:File) {
  if(file.size>32*1024*1024) throw Error('请选择 32 MB 以内的 OBJ 或 STL 文件。')
  const ext=file.name.toLowerCase().split('.').pop()
  let triangles:Float32Array
  if(ext==='stl') {
    const {STLLoader}=await import('three/addons/loaders/STLLoader.js')
    const geo=new STLLoader().parse(await file.arrayBuffer())
    triangles=geo.getAttribute('position').array as Float32Array
    geo.dispose()
  } else if(ext==='obj'){
    const {OBJLoader}=await import('three/addons/loaders/OBJLoader.js')
    const obj=new OBJLoader().parse(await file.text())
    const parts:Float32Array[]=[]
    obj.traverse(node=>{
      if(node instanceof Mesh){
        parts.push(node.geometry.getAttribute('position').array)
        node.geometry.dispose()
      }
    })
    triangles=new Float32Array(parts.reduce((n,a)=>n+a.length,0))
    let start=0
    for(const part of parts){triangles.set(part,start);start+=part.length}
  } else throw Error('请选择 OBJ 或 STL 文件。')
  return normalizeMesh(triangles)
}
