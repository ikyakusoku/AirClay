import {createElement, Pencil, CloudCheck, Undo2, Redo2, RotateCcw, CircleQuestionMark,
  Download, ChevronDown, Focus, Grid3X3, Maximize, Plus, Hand, Video, ShieldCheck, SlidersHorizontal,
  Pentagon, Minus, X, Orbit, Play, Brush, type IconNode} from 'lucide'
import type {Tool} from './clay.ts'
import type {Studio} from './studio.ts'
import {palmCard} from './palmArt.ts'

export function el<T extends HTMLElement=HTMLElement>(id:string) {return document.getElementById(id) as T}
export const btn=(id:string)=>el<HTMLButtonElement>(id)
export const input=(id:string)=>el<HTMLInputElement>(id)
const icons:Record<string,IconNode>={
  pencil:Pencil,saved:CloudCheck, undo:Undo2,redo:Redo2,reset:RotateCcw,help:CircleQuestionMark,
  download:Download,down:ChevronDown,focus:Focus,grid:Grid3X3,full:Maximize,plus:Plus,
  hand:Hand,camera:Video,shield:ShieldCheck,settings:SlidersHorizontal,mesh:Pentagon,minus:Minus,close:X,play:Play
}

function line(d:string,fill='none') {
  return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="'+d+'" fill="'+fill+'"/></svg>'
}

export const tools: [Tool,string,string][]=[
  ['palm','掌塑',createElement(Hand).outerHTML],
  ['grab','捏拉',line('M6.5 11.8 5.1 8.2a1.62 1.62 0 0 1 3-1.2l1.2 2.8V4.7a1.65 1.65 0 0 1 3.3 0v4.2-2.1a1.65 1.65 0 0 1 3.3 0v3-1a1.65 1.65 0 0 1 3.3 0v4.9c0 5-2.7 7.8-7 7.8-2.8 0-4.4-1.1-6-3.1l-3.5-4.3a1.64 1.64 0 0 1 2.2-2.3l3.7 2.5c1-1.7 2.5-2.5 4.1-2.5')],
  ['build','堆起',line('M2.5 19h2.2c2.5 0 2.1-5.4 7.3-5.4s4.8 5.4 7.3 5.4h2.2M12 10V2.8m-3.2 3.3L12 2.8l3.2 3.3')],
  ['press','按压',line('M2.5 14h2.2c2.5 0 2.1 5.4 7.3 5.4s4.8-5.4 7.3-5.4h2.2M12 11V3.8M8.8 8 12 11.3 15.2 8')],
  ['smooth','抚平',line('M2.3 8c3-2.4 5.3-2.4 9 0 3.5 2.3 6.8 2.3 10.4 0M2.3 13c3-2.4 5.3-2.4 9 0 3.5 2.3 6.8 2.3 10.4 0M2.3 18c3-2.4 5.3-2.4 9 0 3.5 2.3 6.8 2.3 10.4 0')],
  ['pinch','收拢',line('M2 12h6m-3-3 3 3-3 3m17-3h-6m3-3-3 3 3 3M10 3c2.5 5 2.5 13 0 18m4-18c-2.5 5-2.5 13 0 18')],
  ['orbit','旋转',createElement(Orbit).outerHTML]
]
export const shapes=[['cat','小猫'],['sphere','球体'],['cube','圆角方块'],['ring','圆环'],['vase','陶瓶']]
export const colors=[['赤陶','#d9875f'],['瓷白','#ede1c9'],['青瓷','#99b7aa'],['雾蓝','#8ca9c5'],['岩灰','#706e72']]

function option(group:string,key:string,label:string,html:string) {
  const b=document.createElement('button')
  b.title=label
  b.setAttribute('aria-label',label)
  b.dataset.key=key
  b.innerHTML=html
  el(group).append(b)
  return b
}
export function select(group:string,key:string) {
  for(const b of el(group).querySelectorAll<HTMLButtonElement>('button[data-key]')) b.setAttribute('aria-pressed',String(b.dataset.key===key))
  if(group==='tools'){
    const row=tools.find(([id])=>id===key&&id!=='palm'&&id!=='orbit')
    const button=btn('detail-toggle')
    button.innerHTML=row?row[2]+row[1]:createElement(Brush).outerHTML+'精修'
    button.setAttribute('aria-pressed',String(!!row))
    button.title=row?'当前笔刷 · '+row[1]+'，点击切换精修笔刷':'精修笔刷  1–5'
    detailsOpen(false)
  }
}

export function detailsOpen(open:boolean){
  el('details').hidden=!open
  btn('detail-toggle').setAttribute('aria-expanded',String(open))
}

export function setupUI() {
  el('drawing').innerHTML=palmCard()
  for(const item of document.querySelectorAll<HTMLElement>('[data-i]')){
    const key=item.dataset.i!
    if(icons[key]) item.replaceWith(createElement(icons[key]))
    else item.outerHTML=line('M12 22a7.4 7.4 0 0 0 7.4-7.4V9.4a7.4 7.4 0 0 0-14.8 0v5.2A7.4 7.4 0 0 0 12 22ZM12 2v8M5 10h14')
      .replace('</svg>',line(({left:'M5 10a7 7 0 0 1 7-8v8Z',right:'M19 10a7 7 0 0 0-7-8v8Z',wheel:'M11 5h2v5h-2Z'} as Record<string,string>)[key],'currentColor').match(/<path.*\/>/)![0]+'</svg>')
  }
  const tip=['掌心抓住，向任意方向推拉','捏出细脊，拖出小突起','沿笔迹堆出凸线','沿笔迹压出凹槽','柔化折痕和接缝','把两侧向中心挤紧','拖动查看其他角度']
  tools.forEach(([id,name,image],i)=>{
    const detail=id!=='palm'&&id!=='orbit'
    const b=option(detail?'details':'tools',id,name,detail?
      image+'<span>'+name+'<small>'+tip[i]+'</small></span><kbd>'+i+'</kbd>':image+name)
    if(id==='palm') el('tools').prepend(b)
    b.title=tip[i]+'  '+i
    b.setAttribute('aria-keyshortcuts',String(i))
  })
  shapes.forEach(([id,name])=>option('presets',id,name,'<canvas id="thumb-'+id+'" width="104" height="104"></canvas>'))
  colors.forEach(([name,color])=>option('swatches',color,name,'').style.setProperty('--color',color))
  select('tools','palm')
  select('swatches',colors[0][1])
  el('material-name').textContent=colors[0][0]
  const speed=input('turn-speed')
  try{
    const old=localStorage.getItem('airclay:turn-speed')
    if(old!==null) speed.value=old
  }catch{ /* use default */ }
  speed.onchange=()=>{
    try{localStorage.setItem('airclay:turn-speed',speed.value)}catch{ /* session only */ }
  }
  for(const [id,unit] of [['radius',' px'],['power','%'],['turn-speed','×']]) {
    const slider=input(id)
    const update=()=>{
      el(id+'Value').textContent=(slider===speed?(+slider.value/100).toFixed(1):slider.value)+unit
      slider.style.setProperty('--fill',((+slider.value-+slider.min)/(+slider.max-+slider.min))*100+'%')
    }
    slider.addEventListener('input',update)
    update()
  }
}
export function viewLabels(studio: Studio) {
  const {yaw:a,pitch:b}=studio
  const coords=[[Math.cos(a),Math.sin(a)*Math.sin(b)],[0,-Math.cos(b)],[-Math.sin(a),Math.cos(a)*Math.sin(b)]]
  el('axes').querySelectorAll('g').forEach((g,i)=>{
    const [x,y]=coords[i], r=Math.hypot(x,y)||1
    g.querySelector('path')!.setAttribute('d','M0 0L'+25*x+' '+25*y)
    g.querySelector('circle')!.setAttribute('cx',String(25*x))
    g.querySelector('circle')!.setAttribute('cy',String(25*y))
    g.querySelector('text')!.setAttribute('x',String(25*x+10*x/r))
    g.querySelector('text')!.setAttribute('y',String(25*y+10*y/r))
  })
  el('zoom').textContent=Math.round(studio.zoom*100)+'%'
}
let timer=0
export function hint(message:string,ms=2600) {
  const node=el('hint')
  clearTimeout(timer)
  node.textContent=message
  node.hidden=false
  timer=window.setTimeout(()=>node.hidden=true,ms)
}
