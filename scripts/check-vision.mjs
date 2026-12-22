import {chromium} from 'playwright'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import {measure} from '../src/gestures.ts'

const browser=await chromium.launch({channel:process.env.BROWSER||'chrome',headless:true,args:['--enable-unsafe-swiftshader']})
try{
  const page=await browser.newPage()
  page.on('console',msg=>console.log(msg.text().slice(0,400)))
  page.on('pageerror',e=>console.error(e))
  await page.goto(process.env.AIRCLAY_URL||'http://127.0.0.1:5173/')
  const fixture=readFileSync('.local/right_hands.jpg').toString('base64')
  const result=await page.evaluate(async base64=>{
    const blob=await (await fetch('data:image/jpeg;base64,'+base64)).blob()
    const bitmap=await createImageBitmap(blob)
    const aspect=bitmap.width/bitmap.height
    const tracker=new Worker('/vision/tracker.js')
    return new Promise((resolve,reject)=>{
      setTimeout(()=>reject(Error('inference timed out')),22000)
      tracker.onmessage=({data})=>{
        if(data.ready) tracker.postMessage({image:bitmap,stamp:performance.now()},[bitmap])
        else if(data.error) reject(Error(data.error))
        else {
          resolve({hands:data.hands,aspect})
          tracker.terminate()
        }
      }
      tracker.onerror=e=>reject(Error(e.message))
    })
  },fixture)
  const counts=result.hands.map(points=>points.length)
  console.log('Landmarks per detected hand',counts)
  assert.deepEqual(counts,[21,21])
  const measured=result.hands.map(hand=>measure(hand,result.aspect,'hover'))
  console.log('Open palms',measured.filter(m=>m.grip==='open').length)
  assert.ok(measured.every(m=>m.detected==='hover'))
} finally {await browser.close()}
