import {chromium} from 'playwright'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {existsSync,readFileSync,readdirSync,writeFileSync,mkdirSync,copyFileSync} from 'node:fs'
import {resolve,join} from 'node:path'
import {zipSync} from 'three/addons/libs/fflate.module.js'
import assert from 'node:assert/strict'

if(process.platform!=='win32') throw Error('The Windows release requires Windows.')
const {version,license}=JSON.parse(readFileSync('package.json','utf8'))
const web=resolve('.local/windows-web'), work=resolve('.local/windows-build'), out=resolve('release')
const prefix='AirClay-'+version+'-Windows'
mkdirSync(work,{recursive:true})
mkdirSync(out,{recursive:true})
const run=(exe,args)=>execFileSync(exe,args,{cwd:work,stdio:'inherit',windowsHide:true})
const put=(file,bytes)=>writeFileSync(join(work,file),bytes)
const read=file=>readFileSync(join(work,file))
const digest=file=>createHash('sha256').update(readFileSync(file)).digest('hex')
assert.equal(license,'UNLICENSED')
assert.ok(!existsSync('LICENSE'))
assert.deepEqual(readdirSync(join(web,'licenses')).sort(),[
  'Apache-2.0.txt','THIRD_PARTY_NOTICES.txt','lucide.txt','manrope.txt','three.txt'])
assert.ok(readFileSync(join(web,'index.html'),'utf8').includes('name="airclay-version" content="'+version+'"'))

const portable=prefix+'-Portable.zip',msi=prefix+'-Setup.msi'
if(!process.argv.includes('--msi-only')){
  await makePortable()
}
async function makePortable(){
  // Emit a multi-resolution Windows icon from the same SVG used in the studio.
  const sizes=[16,24,32,48,64,128,256],png=[]
  const browser=await chromium.launch({channel:process.env.BROWSER||'chrome',headless:true})
  try {
    const page=await browser.newPage()
    const svg=readFileSync('public/mark.svg','utf8')
    await page.setContent('<style>*{margin:0}svg{display:block;width:86%;height:86%;padding:7%;border-radius:24%;background:#fff9f1}</style>'+svg)
    for(const n of sizes){
      await page.setViewportSize({width:n,height:n})
      png.push(await page.screenshot({omitBackground:true}))
    }
  }finally{await browser.close()}
  const ico=Buffer.alloc(6+sizes.length*16)
  ico.writeUInt16LE(1,2)
  ico.writeUInt16LE(sizes.length,4)
  let offset=ico.length
  for(const [i,n] of sizes.entries()){
    const k=6+16*i
    ico[k]=ico[k+1]=n%256
    ico.writeUInt16LE(1,k+4)
    ico.writeUInt16LE(32,k+6)
    ico.writeUInt32LE(png[i].length,k+8)
    ico.writeUInt32LE(offset,k+12)
    offset+=png[i].length
  }
  put('AirClay.ico',Buffer.concat([ico,...png]))

  // Only ship the app entry point and the runtime assets, never a working directory.
  const bundle={'index.html':readFileSync(join(web,'index.html')),'mark.svg':readFileSync(join(web,'mark.svg'))}
  for(const dir of ['assets','shapes','models','vision','licenses']){
    for(const file of readdirSync(join(web,dir)).sort()){
      assert.match(file,/^[A-Za-z0-9_.-]+\.(js|css|woff2|bin|task|wasm|txt)$/)
      bundle[dir+'/'+file]=readFileSync(join(web,dir,file))
    }
  }
  put('studio.zip',zipSync(bundle,{level:6}))
  put('AssemblyInfo.cs','using System.Reflection;\n'+[
    ['Title','AirClay'],['Company','ikyakusoku'],['Product','AirClay'],
    ['Copyright','Copyright (c) 2026 ikyakusoku'],['Description','AirClay - local hand sculpting studio'],
    ['Version',version+'.0'],['FileVersion',version+'.0'],['InformationalVersion',version]
  ].map(([key,value])=>'[assembly: Assembly'+key+'("'+value+'")]').join('\n'))
  const framework=join(process.env.WINDIR,'Microsoft.NET','Framework','v4.0.30319')
  run(join(framework,'csc.exe'),['/nologo','/target:winexe','/platform:anycpu','/optimize+','/codepage:65001',
    '/reference:System.Drawing.dll','/reference:System.Windows.Forms.dll','/reference:System.IO.Compression.dll',
    '/out:AirClay.exe','/resource:studio.zip,studio.zip','/win32icon:AirClay.ico',
    '/win32manifest:'+resolve('windows/AirClay.manifest'),'AssemblyInfo.cs',resolve('windows/Launcher.cs')])

  copyFileSync('THIRD_PARTY_NOTICES.txt',join(work,'THIRD_PARTY_NOTICES.txt'))
  put('QuickStart.txt','\uFEFF'+readFileSync('windows/QuickStart.txt','utf8').replace(/\r?\n/g,'\r\n'))
  const files=['AirClay.exe','QuickStart.txt','THIRD_PARTY_NOTICES.txt']
  const zip=Object.fromEntries(files.map(name=>['AirClay/'+name,read(name)]))
  writeFileSync(join(out,portable),zipSync(zip,{level:0}))
  copyFileSync(join(work,'AirClay.exe'),join(out,'AirClay.exe'))
  console.log('Portable',join(out,portable))
}

if(process.argv.includes('--portable'))process.exit(0)
assert.equal(digest(join(out,'AirClay.exe')),digest(join(work,'AirClay.exe')))
assert.ok(readFileSync('THIRD_PARTY_NOTICES.txt').equals(read('THIRD_PARTY_NOTICES.txt')))

const wix=resolve(process.env.WIX_BIN||'.local/tooling/wix')
if(!existsSync(join(wix,'candle.exe'))) throw Error('Set WIX_BIN to the folder containing WiX 3.14.1 candle.exe and light.exe. See README.md.')
run(join(wix,'candle.exe'),['-nologo','-dVersion='+version,'-ext','WixUIExtension','-out','AirClay.wixobj',resolve('windows/Setup.wxs')])
run(join(wix,'light.exe'),['-nologo','-ext','WixUIExtension','-cultures:zh-cn','-out',join(out,msi),'-spdb','AirClay.wixobj'])
const checks=[msi,portable,'AirClay.exe'].map(name=>digest(join(out,name))+'  '+name+'\n')
writeFileSync(join(out,'SHA256SUMS.txt'),checks.join(''))
console.log(checks.join(''))
