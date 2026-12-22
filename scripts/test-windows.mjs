import {readFileSync,mkdirSync,writeFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {setTimeout as sleep} from 'node:timers/promises'
import http from 'node:http'
import assert from 'node:assert/strict'
import {unzipSync} from 'three/addons/libs/fflate.module.js'

const {version}=JSON.parse(readFileSync('package.json','utf8'))
const packageName='AirClay-'+version+'-Windows-Portable.zip'
const zip=unzipSync(readFileSync('release/'+packageName))
const dir=resolve('.local','便携版测试 AirClay')
mkdirSync(dir,{recursive:true})
const exe=resolve(dir,'AirClay.exe')
assert.ok(readFileSync('release/AirClay.exe').equals(zip['AirClay/AirClay.exe']))
assert.deepEqual(Object.keys(zip).sort(),['AirClay/AirClay.exe','AirClay/QuickStart.txt','AirClay/THIRD_PARTY_NOTICES.txt'])
assert.ok(readFileSync('THIRD_PARTY_NOTICES.txt').equals(zip['AirClay/THIRD_PARTY_NOTICES.txt']))
writeFileSync(exe,zip['AirClay/AirClay.exe'])
const port=4199,base='http://127.0.0.1:'+port+'/'
const launcher=spawn(exe,['--serve',String(port)],{cwd:dir,windowsHide:true,stdio:'ignore'})
const exit=once(launcher,'exit')
function request(host,method,path){
  return new Promise((resolve,reject)=>{
    const req=http.request(base+path,{method,headers:{host}},res=>{res.resume();resolve(res.statusCode)})
    req.on('error',reject);req.end()
  })
}
try{
  let home
  for(let n=0;n<80;n++){
    assert.equal(launcher.exitCode,null,'AirClay failed to start')
    try{home=await fetch(base);break}catch{await sleep(150)}
  }
  assert.ok(home?.ok)
  assert.equal(home.headers.get('X-AirClay-Version'),version)
  assert.ok((await home.text()).includes('name="airclay-version" content="'+version+'"'))
  assert.equal(await request('localhost.invalid:'+port,'GET',''),403)
  assert.equal(await request('127.0.0.1:'+port,'POST',''),405)
  assert.equal(await request('127.0.0.1:'+port,'GET','windows/Launcher.cs'),404)
  assert.equal(await request('127.0.0.1:'+port,'HEAD',''),200)
  const data=unzipSync(readFileSync('.local/windows-build/studio.zip'))
  assert.deepEqual(Object.keys(data).filter(path=>path.startsWith('licenses/')).sort(),[
    'licenses/Apache-2.0.txt','licenses/THIRD_PARTY_NOTICES.txt','licenses/lucide.txt','licenses/manrope.txt','licenses/three.txt'])
  for(const [name,expected] of Object.entries(data)){
    const res=await fetch(base+name)
    assert.equal(res.status,200,name)
    assert.ok(Buffer.from(await res.arrayBuffer()).equals(expected),name)
  }
  console.log('Checked '+Object.keys(data).length+' offline files from packaged launcher')
  const cli=resolve('node_modules/@playwright/test/cli.js')
  const tests=spawn(process.execPath,[cli,'test',...process.argv.slice(2)],{
    stdio:'inherit',windowsHide:true,env:{...process.env,AIRCLAY_URL:base}})
  const [code]=await once(tests,'exit')
  assert.equal(code,0,'Packaged UI tests failed')
}finally{
  if(launcher.exitCode===null) launcher.kill()
  await exit
}
