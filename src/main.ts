import { Studio, clamp } from './studio.ts'
import { History, preset, type ClayData, type Tool } from './clay.ts'
import { Controls } from './input.ts'
import { bindCamera } from './camera.ts'
import { save,load,downloadModel,importFile } from './files.ts'
import { btn,el,input,setupUI,shapes,select,viewLabels,colors,tools,hint,detailsOpen } from './ui.ts'

async function start(){
  setupUI()
  const studio=new Studio(el('view'))
  studio.onView=()=>viewLabels(studio)
  const history=new History()
  const name=el('title'),editor=input('name'),guide=el<HTMLDialogElement>('guide')
  const status=el('saved').querySelector('span')!
  let latest=0
  const project=()=>({data:studio.clay.data,name:name.textContent!,color:studio.color})
  function persist(){
    const task=++latest
    status.textContent='保存中'
    // A reload can interrupt the larger asynchronous mesh write. Keep the two
    // tiny UI fields in synchronous storage as well, if available.
    try {
      localStorage.setItem('airclay:appearance',JSON.stringify({name:name.textContent,color:studio.color}))
    } catch { /* IndexedDB remains the primary store. */ }
    save(project()).then(()=>{if(latest===task) status.textContent='已保存'})
      .catch(()=>{
        status.textContent='未保存'
        hint('无法写入浏览器存储，请导出模型保留作品。')
      })
  }
  function buttons(){
    btn('undo').disabled=!history.past.length
    btn('redo').disabled=!history.future.length
  }
  const controls=new Controls(studio,before=>{
    history.push(before);buttons();persist()
  })
  const show=(data:ClayData,home:boolean)=>{
    studio.show(data,home)
    el('verts').textContent=data.shade.length.toLocaleString('en-US')
    el('faces').textContent=(data.indices.length/3).toLocaleString('en-US')
    select('presets',data.shape)
    buttons()
  }
  function paint(hex:string) {
    const [label,color]=colors.find(c=>c[1]===hex)??colors[0]
    studio.paint(color)
    select('swatches',color)
    el('material-name').textContent=label
  }
  let data:ClayData|undefined
  try {
    const saved=await load()
    if(saved?.data?.positions instanceof Float32Array) {
      data=saved.data
      paint(saved.color)
      name.textContent=saved.name
    }
  }catch{status.textContent='未保存'}
  if(data){
    try {
      const meta=JSON.parse(localStorage.getItem('airclay:appearance')??'null')
      if(meta&&typeof meta.name==='string'){paint(meta.color);name.textContent=meta.name}
    }catch{ /* Use the metadata already loaded with the mesh. */ }
  }
  const initial=data??await preset('cat')
  show(initial,true)
  el('loading').hidden=true
  if(!data) persist()
  bindCamera(controls)
  btn('release-palms').onclick=()=>controls.releasePalms()
  const lesson=el<HTMLDialogElement>('lesson')
  btn('demo').onclick=async()=>{
    if(loading) return
    controls.finish()
    controls.paused=true
    lesson.showModal()
    try {
      const {play}=await import('./demo.ts')
      if(lesson.open) await play()
    }catch(e){
      console.error(e)
      lesson.close()
      hint('无法载入演示。')
    }
  }
  btn('dismiss').onclick=()=>lesson.close()
  lesson.onclose=()=>controls.paused=loading
  // Render the thumbnails in spare frames, after the editable mesh is visible.
  async function miniatures(){
    for(const [id] of shapes){
      const base=(!data&&id==='cat')?initial:await preset(id)
      await new Promise(requestAnimationFrame)
      studio.thumbnail(base,el('thumb-'+id))
    }
  }
  void miniatures().catch(()=>hint('泥坯预览载入失败，请刷新页面。'))

  let loading=false
  async function replace(source:()=>Promise<ClayData>,message:string){
    if(loading) return
    controls.finish()
    controls.paused=loading=true
    el('loading').textContent='正在准备泥坯…'
    el('loading').hidden=false
    try{
      const next=await source()
      history.push(studio.clay.data)
      show(next,true)
      persist()
      hint(message+' · 可撤销',1700)
    }catch(e){
      hint(e instanceof Error&&/[\u4e00-\u9fa5]/.test(e.message)?e.message:'模型载入失败，请检查文件格式。',4000)
    }finally{
      controls.paused=guide.open
      loading=false
      el('loading').hidden=true
    }
  }

  function step(redo:boolean) {
    if(loading) return
    controls.finish()
    const prev=studio.clay.data
    const next=history.step(prev,redo)
    if(!next) return
    show(next,prev.indices!==next.indices)
    persist()
  }
  btn('undo').onclick=()=>step(false)
  btn('redo').onclick=()=>step(true)
  btn('reset').onclick=()=>void replace(async()=>{
    const model=studio.clay.data
    return model.original?{...model,positions:model.original.slice()}:preset(model.shape)
  },'泥坯已重置')
  btn('home').onclick=()=>{controls.finish();studio.home()}
  btn('grid').onclick=()=>btn('grid').setAttribute('aria-pressed',String(studio.toggleGrid()))
  btn('full').onclick=async()=>{
    try{
      if(document.fullscreenElement) await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    }catch{hint('当前浏览器无法切换全屏。')}
  }
  btn('in').onclick=()=>studio.setZoom(studio.zoom+.1)
  btn('out').onclick=()=>studio.setZoom(studio.zoom-.1)
  btn('zoom').onclick=()=>studio.setZoom(1)
  for(const b of document.querySelectorAll<HTMLButtonElement>('[data-key]')){
    const id=b.dataset.key!
    const parent=b.parentElement!.id
    b.onclick=()=>{
      if(parent==='tools'||parent==='details'){
        controls.setTool(id as Tool)
        if(parent==='details') btn('detail-toggle').focus({preventScroll:true})
      }
      if(parent==='swatches'){paint(id);persist()}
      if(parent==='presets'&&id!==studio.clay.data.shape) void replace(()=>preset(id),'已切换至'+b.title)
    }
  }
  btn('detail-toggle').onclick=()=>detailsOpen(el('details').hidden)
  el('tools').addEventListener('focusout',e=>{
    if(e.relatedTarget instanceof Node&&!el('tools').contains(e.relatedTarget)) detailsOpen(false)
  })
  btn('drawer').onclick=()=>document.querySelector('aside')!.classList.toggle('open')
  btn('help').onclick=()=>{
    controls.finish()
    controls.paused=true
    guide.showModal()
  }
  btn('close').onclick=()=>guide.close()
  guide.onclose=()=>controls.paused=loading
  for(const dialog of [guide,lesson]) dialog.onclick=e=>{
    const box=dialog.getBoundingClientRect()
    if(e.target===dialog&&(e.clientX<box.left||e.clientX>box.right||e.clientY<box.top||e.clientY>box.bottom))
      dialog.close()
  }

  btn('rename').onclick=()=>{
    controls.finish()
    editor.value=name.textContent!
    btn('rename').hidden=true
    editor.hidden=false
    editor.focus()
    editor.select()
  }
  editor.onkeydown=e=>{
    if(e.key==='Escape') editor.value=name.textContent!
    if(['Escape','Enter'].includes(e.key)&&!e.isComposing) editor.blur()
  }
  editor.onblur=()=>{
    name.textContent=editor.value.trim()||'未命名作品'
    editor.hidden=true
    btn('rename').hidden=false
    persist()
  }
  const menu=el('menu')
  function menuOpen(open:boolean){
    menu.hidden=!open
    btn('export').setAttribute('aria-expanded',String(open))
  }
  btn('export').onclick=()=>menuOpen(menu.hidden)
  document.addEventListener('pointerdown',e=>{
    if(!(e.target as Element).closest('#tools')) detailsOpen(false)
    if(!(e.target as Element).closest('#menu,#export')) menuOpen(false)
    if(!(e.target as Element).closest('aside,#drawer')) document.querySelector('aside')!.classList.remove('open')
  })
  for(const b of menu.querySelectorAll('button')) b.onclick=async()=>{
    menuOpen(false)
    controls.finish()
    try{await downloadModel(project(),b.dataset.format!)}
    catch(e){console.error(e);hint('无法导出模型，请尝试其他格式。')}
  }
  btn('import').onclick=()=>{controls.finish();input('file').click()}
  input('file').onchange=()=>{
    const file=input('file').files?.[0]
    if(file) void replace(()=>importFile(file),'已导入模型')
    input('file').value=''
  }
  window.addEventListener('keydown',e=>{
    if(e.target===editor||guide.open||lesson.open||e.isComposing||loading) return
    const k=e.key.toLowerCase()
    if(k===' '&&controls.releasePalms()){e.preventDefault();return}
    if(k==='escape'){
      if(!el('details').hidden){detailsOpen(false);btn('detail-toggle').focus();return}
      menuOpen(false);controls.finish();return
    }
    if(e.ctrlKey||e.metaKey){
      if(k==='z'||k==='y'){e.preventDefault();step(k==='y'||e.shiftKey)}
      return
    }
    if(e.altKey) return
    if(k==='f') btn('home').click()
    if(k==='g') btn('grid').click()
    if(/^[0-6]$/.test(k)) controls.setTool(tools[+k][0])
    if(k==='['||k===']'){
      const r=input('radius')
      r.value=String(clamp(+r.value+(k==='['?-6:6),+r.min,+r.max))
      r.dispatchEvent(new Event('input'))
    }
  })
  window.addEventListener('pagehide',()=>controls.finish())
}
start().catch(e=>{
  console.error(e)
  el('loading').hidden=false
  el('loading').textContent='工作台无法加载，请检查本地资源并使用支持 WebGL 2 的浏览器。'
})
