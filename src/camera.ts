import type { Controls } from './input.ts'
import { GestureFilter, type Landmark, type Pose } from './gestures.ts'
import { btn,el,hint } from './ui.ts'

const bones=[[0,1,2,3,4],[0,5,6,7,8],[5,9,10,11,12],[9,13,14,15,16],[13,17,18,19,20],[17,0]]
function draw(canvas:HTMLCanvasElement,poses:Pose[],controls:Controls) {
  const ctx=canvas.getContext('2d')!,w=canvas.width,h=canvas.height
  const driver=controls.orbitDriver
  const palmMode=controls.tool==='palm'&&driver===undefined
  ctx.clearRect(0,0,w,h)
  ctx.lineWidth=3
  for(const {id,points,mode,palm,grip} of poses){
    const contact=controls.palmContact(id)
    ctx.strokeStyle=driver!==undefined ? (id===driver?'#52caff':'#79f0ae') :
      (palmMode?contact:mode==='pinch')?'#ff9560':'#f8e6bc'
    if(palmMode&&(contact||grip!=='closed')){
      ctx.beginPath()
      for(const k of [0,5,9,13,17]) ctx.lineTo(points[k].x*w,points[k].y*h)
      ctx.closePath()
      ctx.fillStyle=contact?'#ea673a96':'#f9d08a57'
      ctx.fill()
      ctx.stroke()
    }
    ctx.fillStyle='#fff'
    ctx.beginPath()
    for(const chain of bones) {
      chain.forEach((v,i)=>{
        const x=w*points[v].x,y=h*points[v].y
        if(i===0) ctx.moveTo(x,y); else ctx.lineTo(x,y)
      })
    }
    ctx.stroke()
    for(const [i,p] of points.entries()){
      ctx.beginPath()
      ctx.arc(w*p.x,h*p.y,(!palmMode&&(i===8||i===4))?7:3,0,Math.PI*2)
      ctx.fill();ctx.stroke()
    }
    if(palmMode&&(contact||grip!=='closed')){
      ctx.beginPath()
      ctx.arc(w*.5-h*palm.x,h*palm.y,contact?13:10,0,Math.PI*2)
      ctx.fillStyle=contact?'#f26c30':'#d69353'
      ctx.strokeStyle='white'
      ctx.fill();ctx.stroke()
    }
  }
}
function cameraError(err:unknown) {
  const name=err instanceof Error?err.name:''
  if(['NotAllowedError','SecurityError'].includes(name)) return '摄像头权限被拒绝，请在网站设置中允许访问后重试。'
  if(['NotFoundError','OverconstrainedError'].includes(name)) return '没有找到摄像头，请连接设备后重试。'
  if(name==='NotReadableError') return '无法读取摄像头，请检查设备是否被其他程序占用。'
  return '无法启动识别，请使用支持 WebGL 2 的 Chrome 或 Edge。'
}

export function bindCamera(controls:Controls) {
  const video=el<HTMLVideoElement>('video'),skel=el<HTMLCanvasElement>('skeleton')
  const badge=el('live'),toggle=btn('camera'),info=el('cam-info'),keys=el('shortcuts')
  const originalKeys=keys.innerHTML
  const filter=new GestureFilter()
  let worker:Worker|undefined,stream:MediaStream|undefined
  let generation=0,active=false,raf=0,watchdog=0,stale=0
  function state(label:string,mode='',action='开启摄像头'){
    badge.dataset.state=mode
    btn('demo').hidden=active
    badge.querySelector('span')!.textContent=label
    toggle.querySelector('span')!.textContent=action
    toggle.classList.toggle('dark',active)
    toggle.classList.toggle('accent',!active)
  }
  function stop(message=''){
    generation++
    cancelAnimationFrame(raf)
    clearTimeout(watchdog)
    clearTimeout(stale)
    worker?.terminate()
    stream?.getTracks().forEach(track=>track.stop())
    worker=stream=undefined
    video.srcObject=null
    video.hidden=skel.hidden=info.hidden=true
    el('turn-setting').hidden=true
    el('drawing').hidden=false
    filter.reset()
    controls.cameraMode(false)
    keys.innerHTML=originalKeys
    keys.classList.remove('tracking')
    active=false
    state(message?'未连接':'未开启',message?'error':'')
    if(message) hint(message,5500)
  }
  async function start(){
    const token=++generation
    active=true
    state('等待授权','','取消开启')
    if(!navigator.mediaDevices?.getUserMedia) {
      stop('请通过本机地址或 HTTPS 打开工作台，以便访问摄像头。')
      return
    }
    try {
      const device=await navigator.mediaDevices.getUserMedia({
        audio:false,video:{width:{ideal:640},height:{ideal:360},facingMode:'user',frameRate:{ideal:30,max:30}}
      })
      if(generation!==token){device.getTracks().forEach(t=>t.stop());return}
      stream=device
      device.getVideoTracks()[0].onended=()=>{if(token===generation) stop('摄像头已断开。')}
      video.srcObject=stream
      await video.play()
      if(generation!==token) return
      skel.width=video.videoWidth
      skel.height=video.videoHeight
      video.hidden=skel.hidden=info.hidden=false
      el('drawing').hidden=true
      info.textContent='正在载入本机模型…'
      state('准备中','','取消开启')
      const engine=worker=new Worker('./vision/tracker.js')
      let busy=false,lastFrame=-1,lastTime=-1
      function fail(reason:unknown){
        if(token!==generation) return
        console.error('Hand tracking:',reason)
        stop('手部模型未能运行，请检查本地资源和浏览器的硬件加速设置。')
      }
      async function pump(now:number){
        if(generation!==token) return
        raf=requestAnimationFrame(pump)
        if(busy||now-lastFrame<32||video.readyState<2||video.currentTime===lastTime) return
        lastTime=video.currentTime;lastFrame=now
        busy=true
        try{
          const image=await createImageBitmap(video)
          if(token!==generation){image.close();return}
          engine.postMessage({image,stamp:now},[image])
        }catch(e){fail(e)}
      }
      watchdog=window.setTimeout(()=>fail('timeout'),20000)
      engine.onerror=fail
      engine.onmessage=({data}:{data:{ready?:boolean,error?:string,hands:Landmark[][],stamp:number}})=>{
        if(token!==generation) return
        if(data.error){fail(data.error);return}
        if(data.ready) {
          clearTimeout(watchdog)
          controls.cameraMode(true)
          state('寻找手部','live','关闭摄像头')
          keys.classList.add('tracking')
          const palm=controls.tool==='palm'
          el('turn-setting').hidden=false
          info.textContent='请张开手掌'
          hint(palm?'伸直定位，弯成握球状抓住，再伸直松开':'食指定位，捏合雕刻',3200)
          raf=requestAnimationFrame(pump)
          return
        }
        busy=false
        clearTimeout(stale)
        const poses=filter.update(data.hands,skel.width/skel.height,data.stamp)
        info.textContent=controls.hands(poses,data.stamp,skel.width/skel.height)
        draw(skel,poses,controls)
        state(['寻找手部','单手跟踪','双手跟踪'][poses.length],'live','关闭摄像头')
        stale=window.setTimeout(()=>{
          if(token!==generation) return
          filter.reset();controls.hands([]);draw(skel,[],controls)
          info.textContent='等待摄像头画面…'
        },550)
      }
    } catch(err){if(token===generation) stop(cameraError(err))}
  }
  toggle.onclick=()=>active?stop():void start()
  window.addEventListener('pagehide',()=>{if(active) stop()})
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden&&active) stop()
  })
}
