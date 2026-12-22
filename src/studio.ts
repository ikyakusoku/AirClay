import { Color, Mesh, OrthographicCamera, PlaneGeometry, Raycaster, Scene, Vector2, Vector3, WebGLRenderer } from 'three'
import { Clay, geometryOf, type ClayData, type Contact } from './clay.ts'
import { clayMaterial, floorMaterial, shadowTexture } from './material.ts'

export const clamp=(x:number,a:number,b:number)=>Math.min(b,Math.max(a,x))

export class Studio {
  canvas: HTMLCanvasElement
  renderer: WebGLRenderer
  scene=new Scene()
  camera=new OrthographicCamera(-2,2,2,-2,.01,50)
  private ray=new Raycaster()
  private material=clayMaterial()
  private shadow=shadowTexture()
  private floor=new Mesh(new PlaneGeometry(24,24),floorMaterial(this.shadow.tex))
  private mesh!: Mesh
  clay!: Clay
  yaw=.32
  pitch=.17
  zoom=1
  scale=180
  width=1
  height=1
  workWidth=1
  workHeight=1
  color='#d7885f'
  private dirty=false
  private handDX=0
  private handDY=0
  private lastTurn=0
  onView=()=>{}
  constructor(canvas: HTMLCanvasElement) {
    this.canvas=canvas
    this.renderer=new WebGLRenderer({canvas,antialias:true,alpha:true,powerPreference:'high-performance'})
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio,2))
    this.floor.rotation.x=-Math.PI/2
    this.scene.add(this.floor)
    this.paint(this.color)
    new ResizeObserver(()=>this.resize()).observe(canvas)
    this.resize()
  }
  show(data: ClayData, home=false) {
    if(this.mesh) {
      this.scene.remove(this.mesh)
      this.clay.geometry.dispose()
    }
    this.clay=new Clay(data)
    this.mesh=new Mesh(this.clay.geometry,this.material)
    this.mesh.frustumCulled=false
    this.scene.add(this.mesh)
    if(home) this.home()
    this.updateFloor()
    this.redraw()
  }
  updateFloor() {
    this.clay.geometry.computeBoundingBox()
    const floor=this.clay.geometry.boundingBox!.min.y-.004
    this.floor.position.y=floor
    this.shadow.draw(this.clay.data.positions,floor,this.yaw)
    this.redraw()
  }
  private resize(){
    this.width=Math.max(1,this.canvas.clientWidth)
    this.height=Math.max(1,this.canvas.clientHeight)
    this.renderer.setSize(this.width,this.height,false)
    this.position()
  }
  private position(){
    const cam=this.camera
    const css=getComputedStyle(this.canvas)
    const read=(key:string)=>parseFloat(css.getPropertyValue(key))||0
    this.workHeight=this.height-read('--reserve')
    this.workWidth=this.width+Math.min(0,read('--left')-read('--side'))
    this.scale=Math.max(12,Math.min(this.workWidth/4.05,this.workHeight/3.55))*this.zoom
    cam.left=-this.workWidth/(2*this.scale);cam.right=cam.left+this.width/this.scale
    cam.top=this.workHeight/(2*this.scale);cam.bottom=cam.top-this.height/this.scale
    cam.position.setFromSphericalCoords(8,Math.PI/2-this.pitch,this.yaw)
    cam.lookAt(0,0,0)
    cam.updateMatrixWorld()
    cam.updateProjectionMatrix()
    this.floor.material.uniforms.opacity.value=clamp((this.pitch-.015)*8,0,1)
    this.onView()
    this.redraw()
  }
  home() {
    this.stopHandOrbit()
    this.yaw=this.clay?.data.shape==='cube'?.55:.32
    this.pitch=this.clay?.data.shape==='cube'?.32:.17
    this.setZoom(1)
  }
  orbit(dx: number,dy: number) {
    this.yaw-=dx*.008
    this.pitch=clamp(this.pitch+dy*.008,-1.54,1.54)
    this.position()
  }
  // Camera samples typically arrive at 15–30 Hz. Spread the requested angle
  // over display frames without adding velocity after the fist is released.
  handOrbit(dx:number,dy:number){
    if(!dx&&!dy) return
    this.handDX+=dx
    this.handDY+=dy
    this.redraw()
  }
  stopHandOrbit(){
    this.handDX=this.handDY=this.lastTurn=0
  }
  private renderTurn(now:number){
    const dt=this.lastTurn?Math.max(1,now-this.lastTurn):16
    const k=Math.hypot(this.handDX,this.handDY)<.08 ? 1 : 1-Math.exp(-dt/28)
    this.orbit(this.handDX*k,this.handDY*k)
    this.handDX*=1-k
    this.handDY*=1-k
    this.lastTurn=k===1?0:now
  }
  setZoom(scale: number){
    this.zoom=clamp(scale,.45,3.5)
    this.position()
  }
  toggleGrid() {
    const u=this.floor.material.uniforms.grid
    u.value=1-u.value
    this.redraw()
    return !!u.value
  }
  paint(color: string) {
    this.color=color
    this.material.uniforms.base.value=new Color(color).convertLinearToSRGB()
    this.redraw()
  }
  pick(x: number,y: number): Contact|undefined {
    if(!this.mesh) return
    this.ray.setFromCamera(new Vector2(x*2/this.width-1,1-y*2/this.height),this.camera)
    return this.clay.surface.pick(this.ray.ray)
  }
  motion(dx:number,dy:number,dz=0) {
    return new Vector3(dx/this.scale,-dy/this.scale,dz).applyQuaternion(this.camera.quaternion)
  }
  redraw() {
    if(this.dirty) return
    this.dirty=true
    requestAnimationFrame(now=>{
      if(this.handDX||this.handDY) this.renderTurn(now)
      this.dirty=false
      this.renderer.render(this.scene,this.camera)
      if(this.handDX||this.handDY) this.redraw()
    })
  }
  // Render a genuine miniature of the editable geometry in the same context.
  thumbnail(data: ClayData, output: HTMLCanvasElement) {
    const view=new Scene(), geo=geometryOf(data)
    const mat=this.material.clone()
    mat.uniforms.grain.value=this.material.uniforms.grain.value
    mat.uniforms.base.value=new Color(0xd4865f).convertLinearToSRGB()
    view.add(new Mesh(geo,mat))
    const cam=new OrthographicCamera(-1.55,1.55,1.55,-1.55,.01,50)
    cam.position.set(2.65,data.shape==='vase'||data.shape==='cube'?3.7:1.65,7)
    cam.lookAt(data.shape==='cat'?.12:0,0,0)
    const renderer=this.renderer, ratio=renderer.getPixelRatio(),size=104
    renderer.setViewport(0,0,size/ratio,size/ratio)
    renderer.setScissor(0,0,size/ratio,size/ratio)
    renderer.setScissorTest(true)
    renderer.render(view,cam)
    output.getContext('2d')!.drawImage(this.canvas,0,this.canvas.height-size,size,size,0,0,output.width,output.height)
    geo.dispose(); mat.dispose()
    renderer.setScissorTest(false)
    renderer.setViewport(0,0,this.width,this.height)
    renderer.render(this.scene,this.camera)
  }
}
