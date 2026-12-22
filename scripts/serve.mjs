import {createServer} from 'node:http'
import {createReadStream,existsSync,statSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {spawn} from 'node:child_process'
import {resolve,sep,extname} from 'node:path'

const dir=fileURLToPath(new URL('../dist',import.meta.url))
if(!existsSync(resolve(dir,'index.html'))) throw new Error('Build AirClay with npm run build first.')
const types={'.html':'text/html; charset=utf-8','.txt':'text/plain; charset=utf-8','.js':'text/javascript; charset=utf-8',
  '.css':'text/css; charset=utf-8','.woff2':'font/woff2','.svg':'image/svg+xml','.wasm':'application/wasm'}
const host='127.0.0.1'
export const server=createServer((req,res)=>{
  const port=req.socket.localPort
  if(req.headers.host!==host+':'+port&&req.headers.host!=='localhost:'+port) {
    res.writeHead(403);res.end();return
  }
  if(!['HEAD','GET'].includes(req.method)){res.writeHead(405);res.end();return}
  let path
  try{path=decodeURIComponent(new URL(req.url,'http://'+host).pathname)}
  catch{res.writeHead(400);res.end();return}
  if(path==='/')path='/index.html'
  if(!/^\/[a-zA-Z0-9_./-]+$/.test(path)){res.writeHead(404);res.end();return}
  const file=resolve(dir,'.'+path)
  if(!file.startsWith(dir+sep)||!statSync(file,{throwIfNoEntry:false})?.isFile()) {
    res.writeHead(404);res.end();return
  }
  res.writeHead(200,{
    'Content-Type':types[extname(file)]||'application/octet-stream',
    'Cache-Control':'no-cache','Permissions-Policy':'camera=(self), microphone=()',
    'X-Content-Type-Options':'nosniff','X-AirClay':'studio',
    'Content-Security-Policy':"default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self' data: blob:; object-src 'none'; frame-ancestors 'none'"
  })
  if(req.method==='HEAD') res.end()
  else createReadStream(file).on('error',()=>res.destroy()).pipe(res)
})
function start(){
  const port=Number(process.env.AIRCLAY_PORT||4188)
  const address='http://'+host+':'+port+'/'
  function launch(){
    console.log('AirClay  '+address)
    if(process.argv.includes('--open') && process.platform==='win32')
      spawn('explorer.exe',[address],{windowsHide:true,stdio:'ignore'}).unref()
  }
  server.on('error',async err=>{
    if(err.code==='EADDRINUSE'){
      const res=await fetch(address,{method:'HEAD',redirect:'manual'}).catch(()=>undefined)
      if(res?.headers.get('X-AirClay')==='studio'){launch();return}
    }
    console.error(err.message)
    process.exitCode=1
  })
  server.listen(port,host,launch)
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)) start()
