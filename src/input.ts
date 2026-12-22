import { Vector3 } from 'three'
import { snapshot, type Contact, type ClayData, type Tool, type Stroke } from './clay.ts'
import { depthFromScale, FistOrbit, type Pose } from './gestures.ts'
import { el, input, select } from './ui.ts'
import { Studio } from './studio.ts'
import { palmMeasure,PalmTracker,type HandPad } from './palmInput.ts'

type Touch = {
  x:number; y:number; time:number
  seen?:number
  label?:string
  initialSize:number; z:number
  mode:'orbit'|'sculpt'|'miss'
  stroke?: Stroke
}
export class Controls {
  tool:Tool='palm'
  private tracker=new PalmTracker()
  private studio:Studio
  private touches=new Map<number,Touch>()
  private before?:ClayData
  private dirty=false
  private pointer?:number
  private mouseFrame=0
  private point={x:0,y:0,depth:false}
  private blocked=new Set<number>()
  private orbit=new FistOrbit()
  orbitDriver?:number
  private camera=false
  private onCommit:(before:ClayData)=>void
  paused=false
  constructor(studio:Studio,commit:(before:ClayData)=>void) {
    this.studio=studio
    this.onCommit=commit
    this.bindMouse()
  }
  setTool(tool:Tool) {
    this.finish()
    this.tool=tool
    select('tools',tool)
    if(this.camera) this.handTips()
  }
  private handTips(){
    el('shortcuts').innerHTML=this.tool==='palm'?
      '<span>弯指抓住，伸直松开</span><span>往镜头压，往自己拉</span><span>一手握拳，另一手摆动旋转</span>':
      '<span>食指定位</span><span>捏合雕刻</span><span>一手握拳，另一手摆动旋转</span>'
  }
  palmContact(id:number){
    return !!this.touches.get(id)?.stroke
  }
  get radius(){
    const r=+input('radius').value
    return this.tool==='palm'?Math.min(r*1.42,Math.min(this.studio.workWidth,this.studio.workHeight)*.32):r
  }
  private show(id:number,x:number,y:number,state:'hidden'|'idle'|'hover'|'engaged') {
    const node=el('brush'+Math.max(0,id))
    node.hidden=state==='hidden'
    if(id===-1) this.studio.canvas.classList.toggle('working',!node.hidden)
    if(node.hidden) return
    node.className='cursor '+state+(id>=0?' hand':'')
    const stroke=this.touches.get(id)?.stroke
    const axis=stroke?.tool==='grab'?stroke.axis:undefined
    node.classList.toggle('squeezing',!!axis)
    if(axis){
      const screen=axis.clone().applyQuaternion(this.studio.camera.quaternion.clone().invert())
      node.style.setProperty('--angle',Math.atan2(-screen.y,screen.x)+'rad')
      node.style.setProperty('--opening',(86-32*(stroke?.compression??0))+'%')
    }
    node.style.left=x+this.studio.canvas.offsetLeft+'px'
    node.style.top=y+this.studio.canvas.offsetTop+'px'
    node.style.width=node.style.height=(state==='idle'?18:this.radius*2)+'px'
    if(this.tool==='palm'&&(!stroke||stroke.tool==='palm')){
      this.padShape(node,0,0)
    }
  }
  private padShape(node:HTMLElement,angle:number,pressure:number){
    node.classList.add('pad')
    node.style.setProperty('--roll',angle+'rad')
    node.style.setProperty('--force',String(pressure))
    node.style.width=this.radius*1.72+'px'
    node.style.height=this.radius*2.36+'px'
  }
  private start(id:number,x:number,y:number,tool:Tool,pose?:Pose,pad?:HandPad) {
    const s=this.studio
    const contact=tool==='orbit'?null:s.pick(x,y)
    const t:Touch={x,y,time:performance.now(),initialSize:pose?.size??0,z:0,mode:'miss'}
    if(tool==='orbit'||(!contact&&id===-1)) {
      t.mode='orbit'
      if(id===-1) s.canvas.classList.add('turning')
    } else if(contact) {
      t.mode='sculpt'
      t.stroke={...contact,tool,radius:this.radius/s.scale,strength:+input('power').value/100,
        mirror:input('sym').checked}
      this.before??=snapshot(s.clay.data)
      if(tool==='palm'){
        const angle=pad?.angle??0
        t.stroke.axis=s.motion(Math.sin(angle),-Math.cos(angle)).normalize()
        t.z=pad?.depth??0
        t.label='已抓住'
      }
      if(tool==='grab'&&pose){
        t.stroke.axis=s.motion(pose.axis.x,pose.axis.y).normalize()
        t.stroke.compression=pose.compression
      }
      if(tool==='palm') s.clay.dab(t.stroke,new Vector3(),0)
      else if(tool!=='grab'||pose) this.act(t.stroke,new Vector3(),.045)
    }
    this.touches.set(id,t)
    this.show(id,x,y,t.stroke?'engaged':id===-1?'hidden':'idle')
  }
  private act(stroke:Stroke,delta:Vector3,time:number) {
    if(this.studio.clay.dab(stroke,delta,time)) {
      this.dirty=true
      this.studio.clay.update()
      this.studio.redraw()
    }
  }
  private move(id:number,x:number,y:number,pose?:Pose,depth=false) {
    const s=this.studio,t=this.touches.get(id)!
    const dx=x-t.x, dy=y-t.y, now=performance.now()
    const dt=(now-t.time)/1000
    t.x=x;t.y=y;t.time=now
    if(t.mode==='orbit'){
      if(!this.before) s.orbit(dx,dy)
      if(id>=0) this.show(id,x,y,'idle')
      return
    }
    if(!t.stroke) {this.show(id,x,y,'idle');return}
    const stroke=t.stroke
    if(stroke.tool==='palm'){
      if(!dx&&!dy) return
      const delta=depth?stroke.normal.clone().multiplyScalar(-dy/s.scale):s.motion(dx,dy)
      this.act(stroke,delta,dt)
      this.show(id,x,y,'engaged')
    } else if(stroke.tool==='grab') {
      // Moving toward the lens pushes inward in both sculpting tools.
      const z=pose?-depthFromScale(pose.size,t.initialSize):0
      const delta=depth?s.motion(0,0,-dy/s.scale):s.motion(dx,dy,z-t.z)
      t.z=z
      stroke.compression=pose?.compression
      this.act(stroke,delta,dt)
      this.show(id,x,y,'engaged')
    } else {
      const hit=s.pick(x,y)
      if(hit) {
        this.follow(stroke,hit)
        this.act(stroke,new Vector3(),dt)
      }
      this.show(id,x,y,hit?'engaged':id<0?'hidden':'idle')
    }
  }
  private follow(stroke:Stroke,hit:Contact) {
    stroke.point.copy(hit.point)
    stroke.normal.copy(hit.normal)
    stroke.vertex=hit.vertex
  }
  private stop(id:number) {
    this.show(id,0,0,'hidden')
    const t=this.touches.get(id)
    if(!t) return
    this.touches.delete(id)
    if(id===-1) this.studio.canvas.classList.remove('turning')
    this.commitIfFree()
  }
  private commitIfFree(){
    if(this.before&&![...this.touches.values()].some(a=>a.stroke)) {
      if(this.dirty) {
        this.studio.updateFloor()
        this.onCommit(this.before)
      }
      this.before=undefined
      this.dirty=false
    }
  }
  private resetPalms(){
    this.tracker.reset()
    el('release-palms').hidden=true
  }
  releasePalms(){
    if(!this.camera||this.tool!=='palm'||this.paused) return false
    this.finish()
    return true
  }
  finish() {
    this.resetPalms()
    this.orbit.reset()
    this.orbitDriver=undefined
    this.studio.stopHandOrbit()
    el('orbit-guide').hidden=true
    cancelAnimationFrame(this.mouseFrame)
    this.pointer=undefined
    for(const id of [-1,0,1]) {
      if(this.touches.has(id)&&id>=0) this.blocked.add(id)
      this.stop(id)
    }
  }
  cameraMode(active:boolean) {
    this.finish()
    this.camera=active
    if(active) this.handTips()
    this.blocked.clear()
  }
  private sculptPalms(poses:Pose[],stamp:number,aspect:number){
    const s=this.studio
    const pads=this.tracker.update(poses,aspect,s.workWidth,s.workHeight,stamp)
    const active:string[]=[]
    let message='伸直四指，让掌心入镜'
    for(const id of [0,1]){
      if(!pads.some(p=>p.id===id&&p.held)&&this.touches.has(id)) this.stop(id)
    }
    for(const pad of pads){
      const {id,x,y,angle,depth}=pad
      let touch=this.touches.get(id)
      const hit=!!touch||!!s.pick(x,y)
      if(pad.held&&!touch&&hit){
        this.start(id,x,y,'palm',undefined,pad)
        touch=this.touches.get(id)
      }
      let label:string
      if(touch?.stroke){
        const stroke=touch.stroke
        // The landed patch stays captured, even beyond the silhouette.
        // Both hands have their own reference, normal and signed depth.
        const dx=x-touch.x,dy=y-touch.y,dz=depth-touch.z
        if(Math.hypot(dx,dy)>1.5||Math.abs(dz)>.01){
          const delta=s.motion(dx,dy).addScaledVector(stroke.normal,dz*stroke.radius)
          this.act(stroke,delta,0)
          touch.x=x;touch.y=y;touch.z=depth
          touch.label=depth>.035?'拉出':depth<-.035?'压入':'拖动'
        }
        touch.seen=stamp
        label=touch.label!
        active.push(label)
      }else if(!pad.armed){
        label='先伸直四指'
        message=label
      }else if(!hit){
        label=pad.held?'未接触':'已松开'
        message='把掌心圆点移到泥面'
      }else{
        label='已松开'
        message='四指弯成握球状抓住'
      }
      this.show(id,x,y,touch?'engaged':hit?'hover':'idle')
      const node=el('brush'+id)
      this.padShape(node,angle,Math.min(1,Math.abs(depth)))
      node.dataset.action=label
      node.querySelector('span')!.textContent=label
    }
    el('release-palms').hidden=!active.length
    return active.length?active.join(' / ')+' · 伸直松开':message
  }
  hands(poses:Pose[],stamp=performance.now(),aspect=16/9) {
    if(this.pointer!==undefined||this.paused) {
      for(const pose of poses) if(pose.mode!=='hover') this.blocked.add(pose.id)
      return '已暂停'
    }
    const s=this.studio
    let status='请张开手掌'
    if(this.tool==='palm'){
      // A curved hand can overlap the knuckles in the image. Reserve
      // orbit for a true fist, and never take over a moving palm stroke.
      poses=poses.map(p=>p.grip==='closed'&&palmMeasure(p,aspect).posture!=='fist'?
        {...p,grip:'partial' as const}:p)
      if(!this.dirty&&poses.length===2&&poses.some(p=>p.grip==='closed')){
        for(const id of [0,1]) this.stop(id)
      }
    }
    for(const id of [0,1]){
      if(!poses.some(p=>p.id===id)){
        const touch=this.touches.get(id)
        if(this.tool!=='palm'&&touch?.stroke&&touch.seen!==undefined&&stamp-touch.seen<150) continue
        if(this.touches.has(id)) this.blocked.add(id)
        this.stop(id)
      }
    }
    // A held brush keeps ownership until release. Navigation never starts
    // halfway through a stroke, even if the second hand comes into view.
    if(this.touches.size) this.orbit.reset()
    const nav=this.touches.size?undefined:this.orbit.update(poses,stamp)
    this.orbitDriver=nav?.driver
    const guide=el('orbit-guide')
    guide.hidden=!nav
    if(!nav?.tracking) s.stopHandOrbit()
    if(nav){
      this.resetPalms()
      for(const id of [0,1]) this.show(id,0,0,'hidden')
      // A pinch made during view movement must not write to the mesh when
      // the modifier is released. A new pinch needs an open hand first.
      for(const pose of poses) if(pose.mode==='pinch'||pose.closing) this.blocked.add(pose.id)
      const label=nav.tracking?'旋转视角 · 松拳即停':'视角暂停 · 另一只手自然移动'
      if(guide.textContent!==label) guide.textContent=label
      if(nav.tracking){
        const gain=+input('turn-speed').value/100
        s.handOrbit(nav.dx*920*gain,nav.dy*670*gain)
      }
      return nav.tracking?'移动蓝色手 · 松拳停止':'请让两手入镜'
    }
    if(this.tool==='palm') return this.sculptPalms(poses,stamp,aspect)
    for(const pose of poses){
      const {id,x:u,y:v,mode,grip,closing}=pose
      const x=s.workWidth*u,y=s.workHeight*v
      if(mode==='hover'&&!closing) this.blocked.delete(id)
      if(this.tool==='orbit'||(mode==='hover'&&grip==='closed')){
        if(this.touches.has(id)) this.stop(id)
        this.show(id,0,0,'hidden')
        status='一手握拳，另一手摆动'
        continue
      }
      if(mode==='hover'||this.blocked.has(id)){
        if(this.touches.has(id)) this.stop(id)
        const hit=s.pick(x,y)
        this.show(id,x,y,hit?'hover':'idle')
        status=this.blocked.has(id)?'请先松开手指':hit?'捏合开始雕刻':'将光圈移到泥面'
      } else {
        if(!this.touches.has(id)) this.start(id,x,y,this.tool,pose)
        else if(closing) this.move(id,x,y,pose)
        this.touches.get(id)!.seen=stamp
      }
    }
    const active=[...this.touches.values()]
    const count=active.filter(t=>t.mode==='sculpt').length
    if(count) return count>1?'双手塑形中':'雕刻中 · 松开定型'
    return active.length?'松开后对准泥面':status
  }
  private bindMouse() {
    const s=this.studio,canvas=s.canvas
    let lastHover=0,preview=0
    const tick=()=>{
      if(this.pointer===undefined) return
      this.move(-1,this.point.x,this.point.y,undefined,this.point.depth)
      this.mouseFrame=requestAnimationFrame(tick)
    }
    const read=(e:PointerEvent)=>{
      const box=canvas.getBoundingClientRect()
      this.point={x:e.clientX-box.left,y:e.clientY-box.top,depth:e.altKey}
    }
    canvas.onpointerdown=e=>{
      if(this.paused||this.pointer!==undefined||!s.clay) return
      e.preventDefault()
      this.finish()
      this.pointer=e.pointerId
      canvas.setPointerCapture(e.pointerId)
      read(e)
      const {x,y}=this.point
      const tool=e.button!==0?'orbit':e.shiftKey?'smooth':this.tool
      this.start(-1,x,y,tool)
      this.mouseFrame=requestAnimationFrame(tick)
    }
    canvas.onpointermove=e=>{
      if(this.pointer!==undefined&&this.pointer!==e.pointerId) return
      read(e)
      if(this.camera||this.paused||this.pointer!==undefined||preview||!s.clay) return
      preview=requestAnimationFrame(()=>{
        preview=0
        if(this.pointer!==undefined||this.camera||this.paused) return
        const {x,y}=this.point
        const on=this.tool!=='orbit'&&s.pick(x,y)
        this.show(-1,x,y,on?'hover':'hidden')
        lastHover=performance.now()
      })
    }
    canvas.onpointerup=e=>{
      if(this.pointer!==e.pointerId) return
      read(e)
      const {x,y,depth}=this.point
      const t=this.touches.get(-1)
      if(t&&(x!==t.x||y!==t.y)) this.move(-1,x,y,undefined,depth)
      this.finish()
    }
    canvas.onpointercancel=canvas.onlostpointercapture=e=>{
      if(e.pointerId===this.pointer) this.finish()
    }
    canvas.onpointerleave=()=>{
      cancelAnimationFrame(preview)
      preview=0
      lastHover=0
      if(this.pointer===undefined&&!this.camera) this.show(-1,0,0,'hidden')
    }
    canvas.onwheel=e=>{
      e.preventDefault()
      if(!this.before) s.setZoom(s.zoom*Math.exp(-e.deltaY*.001))
    }
    canvas.oncontextmenu=e=>e.preventDefault()
    input('radius').addEventListener('input',()=>{
      if(!this.camera&&lastHover&&!el('brush0').hidden) this.show(-1,this.point.x,this.point.y,'hover')
    })
    window.addEventListener('blur',()=>this.finish())
  }
}
