import { cpSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { build } from 'esbuild'
cpSync('THIRD_PARTY_NOTICES.txt','public/licenses/THIRD_PARTY_NOTICES.txt')
const model=readFileSync('public/models/hand_landmarker.task')
if (createHash('sha256').update(model).digest('hex') !== 'fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1')
  throw new Error('手部识别模型不完整，请按 README 中的地址重新下载。')
cpSync('node_modules/@mediapipe/tasks-vision/wasm', 'public/vision', {recursive:true})
// MediaPipe 0.10 loads its WASM glue with importScripts(), hence a classic worker.
await build({entryPoints:['src/vision.worker.ts'],bundle:true,minify:true,
  format:'iife',target:'es2022',outfile:'public/vision/tracker.js'})
