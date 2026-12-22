import { Pause, Play, RotateCcw, createElement } from 'lucide'
import { Vector3 } from 'three'
import { Studio,clamp } from './studio.ts'
import { preset,snapshot,type ClayData,type Stroke } from './clay.ts'
import { btn,el,input } from './ui.ts'
import { handArt } from './palmArt.ts'

const dialog=el<HTMLDialogElement>('lesson'),bar=input('time'),button=btn('pause')
const overlay=document.getElementById('tips')!
let studio:Studio,source:ClayData,positions:Float32Array[]=[]
let raf=0,t=0,playing=false,previous=-1
const steps=16, total=7000

const examples={
  pull:{zoom:.98,yaw:.71,move:'保持弯曲，向左上方拖，拉出一块泥',
    hands:[{x:-.71,y:.58,dx:-.48,dy:.49,dz:.31,r:.50}]},
  push:{zoom:1.12,yaw:-.85,move:'保持弯曲，手掌向镜头推，压出凹面',
    hands:[{x:.20,y:0,dx:0,dy:0,dz:-.50,r:.66}]},
  both:{zoom:1.04,yaw:-.68,move:'左边向镜头推，右边往自己身边拉',
    hands:[{x:-.56,y:.2,dx:0,dy:0,dz:-.43,r:.52},
      {x:.61,y:-.15,dx:.14,dy:0,dz:.56,r:.52}]}
}
type Example=keyof typeof examples
let example:Example='pull'
function ease(a:number,b:number,x:number){
  const f=clamp((x-a)/(b-a),0,1)
  return f*f*(3-2*f)
}

// Every example uses the actual palm strokes on a separate mesh. The
// second hand may keep pulling after the first one has released.
function prepare(){
  const s=studio,{hands,zoom}=examples[example]
  s.show(snapshot(source))
  s.yaw=0;s.pitch=.08;s.setZoom(zoom)
  const grips:Stroke[]=hands.map(a=>{
    const hit=s.pick(s.width/2+a.x*s.scale,s.height/2-a.y*s.scale)!
    const grip:Stroke={...hit,tool:'palm',radius:a.r,strength:.65,mirror:false,
      axis:s.motion(0,-1).normalize()}
    s.clay.dab(grip,new Vector3(),0)
    return grip
  })
  positions=[source.positions]
  for(let i=1;i<=steps;i++){
    for(const [index,grip] of grips.entries()){
      const a=hands[index],count=example==='both'&&index===0?11:steps
      if(i>count) continue
      const motion=s.motion(a.dx*s.scale,-a.dy*s.scale).addScaledVector(grip.normal,a.dz)
      s.clay.dab(grip,motion.divideScalar(count),1/30)
    }
    positions.push(s.clay.data.positions.slice())
  }
}

function render(){
  const s=studio,action=examples[example]
  const progress=ease(1850,4580,t)
  const frame=progress*steps
  if(previous!==frame) {
    const lo=Math.floor(frame),a=positions[lo],b=positions[Math.min(steps,lo+1)]
    const dst=s.clay.data.positions
    for(let i=0;i<dst.length;i++) dst[i]=a[i]+(b[i]-a[i])*(frame-lo)
    s.clay.update()
    previous=frame
  }
  s.yaw=action.yaw*ease(5550,6960,t)
  s.setZoom(action.zoom)
  const k=clamp(s.scale/104,.46,1.02)
  overlay.innerHTML=action.hands.map((a,index)=>{
    const early=example==='both'&&index===0
    const end=early?3610:4660
    const amount=early?Math.min(1,frame/11):progress
    const flex=ease(880,1680,t)-ease(end,end+500,t)
    const x=s.width/2+(a.x+a.dx*amount)*s.scale
    const y=s.height/2-(a.y+a.dy*amount)*s.scale
    const scale=k*(1-a.dz*.40*amount)
    const label=flex<.3?'已松开':progress===0?'已抓住':a.dz>0?'拉出':'压入'
    const color=flex<.3?'#514b45':a.dz>0?'#296b60':'#ac4827'
    return `<g opacity="${1-ease(end+720,end+1050,t)}">
      ${handArt(x,y,a.x<0?1:-1,scale,a.x<0?-7:7,flex)}
      <g transform="translate(${x} ${Math.min(s.height-18,y+77*scale)})">
        <rect x="-26" y="-11" width="52" height="22" rx="11" fill="${color}"/>
        <text text-anchor="middle" fill="white" font-size="12" y="4">${label}</text>
      </g>
    </g>`
  }).join('')
  el('instruction').textContent=t<900?'①  手掌入镜，伸直四指对准泥面':
    t<1850?'②  四指弯成握球状，抓住接触点':
    t<4660?(example==='both'&&t>3610?'左边伸直松开，右边继续拉':'③  '+action.move):
    t<5650?'④  原地伸直四指，泥面保持形状':'一手握拳，另一只手摆动旋转视角'
  bar.value=String(Math.round(t))
  bar.style.setProperty('--fill',String(t/total*100)+'%')
}
function update(){
  button.replaceChildren(createElement(playing?Pause:t===total?RotateCcw:Play))
  button.setAttribute('aria-label',playing?'暂停演示':t===total?'重播演示':'继续演示')
}
function pause(){
  cancelAnimationFrame(raf)
  playing=false
  update()
}
function resume(){
  if(t===total)t=0
  playing=true
  update()
  let last=performance.now()
  const tick=(now:number)=>{
    if(!playing||!dialog.open) return
    t=clamp(t+Math.max(0,now-last),0,total)
    last=now
    render()
    if(t>=total) pause()
    else raf=requestAnimationFrame(tick)
  }
  raf=requestAnimationFrame(tick)
}
export async function play(){
  source??=await preset('sphere')
  if(!dialog.open) return
  studio??=new Studio(el('demo-view'))
  const buttons=el('examples').querySelectorAll('button')
  function choose(id:Example){
    pause()
    if(!positions.length||example!==id){
      example=id
      prepare()
    }
    for(const b of buttons) b.setAttribute('aria-pressed',String(b.dataset.move===id))
    t=0
    previous=-1
    resume()
  }
  for(const b of buttons) b.onclick=()=>choose(b.dataset.move as Example)
  choose('pull')
  dialog.addEventListener('close',pause,{once:true})
  bar.oninput=()=>{t=Number(bar.value);pause();render()}
  button.onclick=()=>playing?pause():resume()
}
