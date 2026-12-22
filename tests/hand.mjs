// Artificial normalized landmarks for deterministic gesture and UI tests.
export function hand(mode,x=.5,y=.405){
  const points=Array.from({length:21},()=>({x,y:y+.15,z:0}))
  points[0].y=y+.38
  points[4]={x:x+(mode==='pinch'?.009:.11),y:y+.01,z:0}
  for(let i=0;i<4;i++){
    const j=i*4+5
    points[j]={x:x+.04*i,y:y+.18,z:0}
    points[j+1]={x:x+.04*i,y:y+.09,z:0}
    points[j+3]={x:x+.04*i,y:y+(mode==='fist'?.21:0),z:0}
  }
  if(mode==='curled-pinch'){
    // Thumb and bent index touch while the remaining fingertips fold inward.
    // In this pose all four fingertips are nearer the wrist than their PIPs.
    points[4]={x:x+.012,y:y+.003,z:0}
    points[6].y=y-.02
    for(const i of [12,16,20]) points[i].y=y+.21
  }
  if(mode==='palm'){
    points[4]={x:x-.085,y:y+.12,z:0}
    for(let i=0;i<4;i++) points[8+4*i].x=x-.03+.063*i
  }
  return points
}
// Scale the whole relaxed hand about the palm centre without changing
// the spacing of individual fingers relative to the palm.
export function palm(x=.5,y=.575,size=1){
  return hand('palm').map(p=>({x:x+(p.x-.54)*size,y:y+(p.y-(.405+.18+.2/3))*size,z:0}))
}
export function cup(x=.5,y=.575,size=1){
  const h=palm(x,y,size)
  for(const i of [5,9,13,17]){
    h[i+1]={x:h[i].x,y:h[i].y-.085*size,z:-.022*size}
    h[i+2]={x:h[i].x,y:h[i].y-.08*size,z:-.055*size}
    h[i+3]={x:h[i].x,y:h[i].y-.038*size,z:-.07*size}
  }
  return h
}
