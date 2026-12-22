import {chromium} from 'playwright'
import {mkdirSync} from 'node:fs'
mkdirSync('.local',{recursive:true})
const browser=await chromium.launch({channel:'chrome',headless:true,args:['--enable-unsafe-swiftshader','--disable-dev-shm-usage']})
try {
 const page=await browser.newPage({viewport:{width:1440,height:900}})
 page.on('console',msg=>{if(['warning','error'].includes(msg.type()))console.log(msg.text().slice(0,1200))})
 page.on('pageerror',msg=>console.log(msg))
 await page.goto(process.env.AIRCLAY_URL||'http://127.0.0.1:5173/',{waitUntil:'networkidle'})
 await page.waitForTimeout(800)
 for(const [width,height] of [[1440,900],[1280,720],[390,844]]) {
   await page.setViewportSize({width,height})
   await page.waitForTimeout(500)
   await page.screenshot({path:'.local/view-'+width+'.png'})
 }
 await page.setViewportSize({width:1280,height:800})
 await page.locator('#demo').click()
 await page.waitForFunction(()=>document.getElementById('time').valueAsNumber>0)
 for(const t of [650,4300,7000]){
   await page.locator('#time').evaluate((bar,t)=>{
     bar.value=t;bar.dispatchEvent(new Event('input'))
   },t)
   await page.waitForTimeout(170)
   await page.locator('#lesson').screenshot({path:'.local/demo-'+t+'.png'})
 }
} finally {await browser.close()}
