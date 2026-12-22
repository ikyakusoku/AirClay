import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision'

const send=(message:unknown)=>self.postMessage(message)
async function run(){
  const root=new URL('.',self.location.href)
  const wasm=await FilesetResolver.forVisionTasks(root.href.slice(0,-1))
  const tracker=await HandLandmarker.createFromOptions(wasm,{
    baseOptions:{
      modelAssetPath:new URL('../models/hand_landmarker.task',root).href,
      delegate:'CPU'
    },
    runningMode:'VIDEO', numHands:2, minHandDetectionConfidence:.57,
    minHandPresenceConfidence:.55, minTrackingConfidence:.53,
  })
  self.onmessage=({data}:{data:{image:ImageBitmap,stamp:number}})=>{
    const {image,stamp}=data
    try {
      const result=tracker.detectForVideo(image,stamp)
      send({hands:result.landmarks,stamp})
    } catch(error) {
      send({error:String(error)})
    } finally {image.close()}
  }
  send({ready:true})
}
run().catch(error=>send({error:String(error)}))
