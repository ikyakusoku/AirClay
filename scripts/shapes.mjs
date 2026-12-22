// Negative values are inside the clay. All dimensions are in studio units.
const { abs, sqrt, min, max, sin, cos } = Math
const clamp = x => max(0, min(1, x))
const mix = (a,b,t) => a+(b-a)*t
const length = (x,y,z) => sqrt(x*x+y*y+z*z)
function join(a,b,k) {
  const h = max(0,k-abs(a-b))
  return min(a,b) - h*h*.25/k
}
const cut = (a,b,k) => -join(-a,b,k)
function oval(x,y,z,a,b,c) {
  return (length(x/a,y/b,z/c)-1)*min(a,b,c)
}
function stroke(x,y,z, ax,ay,az, bx,by,bz, r,s=r) {
  x-=ax; y-=ay; z-=az
  const dx=bx-ax, dy=by-ay, dz=bz-az
  const l2=dx*dx+dy*dy+dz*dz
  let t=(x*dx+y*dy+z*dz)/l2
  if(r!==s) {
    const perp=length(x-t*dx,y-t*dy,z-t*dz)
    t+=perp*(s-r)/sqrt(l2*(l2-(s-r)**2))
  }
  t=clamp(t)
  return length(x-dx*t,y-dy*t,z-dz*t)-mix(r,s,t)
}

const spline=(t,a,b,c,d)=>a*(1-t)**3+3*b*t*(1-t)**2+3*c*t*t*(1-t)+d*t**3
const tailPath=Array.from({length:21},(_,i)=>{
  const t=i/20
  return [spline(t,.58,1.04,1.65,1.18),spline(t,-1.089,-1.064,-.382,-.012),
    mix(-.43,-.21,t),spline(t,.188,.142,.125,.175)]
})
function kitten(x,y,z) {
  const u=abs(x)
  // Pear-shaped belly and seated haunches.
  let body=oval(x,y+.66,z+.09,.81-.15*(y+.7),.88,.77)
  if (y<.05) {
    body=join(body,oval(u-.64,y+.918,z+.13,.35,.44,.54),.135)
    body=join(body,oval(u-.723,y+1.175,z-.293,.24,.197,.337),.076)
    const arm=stroke(u,y,z, .438,-.475,.374, .314,-1.132,.647, .186,.226)
    body=join(body,arm,.122)
    body=join(body,oval(u-.316,y+1.166,z-.695,.235,.201,.29),.072)
  }
  if (x>.34 && y<.53) {
    // A single swept tail with a rounded, inward-curled tip.
    let tail=10
    for(let i=1;i<tailPath.length;i++){
      const a=tailPath[i-1],b=tailPath[i]
      tail=min(tail,stroke(x,y,z,a[0],a[1],a[2],b[0],b[1],b[2],a[3],b[3]))
    }
    body=join(body,tail,.086)
  }
  body=cut(body,1.294+y,.048)
  if (y<-.58) return body

  // Slightly tilted head. Use the same local coordinates for the carvings.
  const h=y-.449-.055*x, a=abs(x+.055*(y-.449)), b=z-.032
  const width=1.004-.09*h
  let head=oval(a,h,b,width,.756,.847)
  if(h>.07) {
    const ear=stroke(a,h,b*1.2, .577,.389,-.035, .769,.839,-.029, .346,.109)
    head=join(head,ear,.132)
    if(b>-.19) {
      const hollow=stroke(a,h,b, .605,.461,.221, .742,.755,.122, .135,.058)
      head=cut(head,hollow,.055)
    }
  }
  if(b>.24 && h<.42 && h>-.64 && a<.98) {
    // Cheeks, a short muzzle and a rounded triangle nose.
    head=join(head,oval(a-.407,h+.176,b-.509,.411,.288,.242),.112)
    head=join(head,oval(a-.113,h+.163,b-.783,.176,.141,.136),.048)
    head=join(head,stroke(a,h,b, 0,-.102,.936, .061,-.068,.937, .038,.036),.015)
    // Engraved arcs follow the curvature of the face, including the whiskers.
    const t=clamp((a-.24)/.254)
    const ex=.24+.254*t, ey=.001+.067*4*t*(1-t)+.006*t
    const ez=.847*sqrt(max(0,1-(ex/width)**2-(ey/.756)**2))
    head=cut(head,length(a-ex,h-ey,b-ez+.012)-.034,.014)
    const m=clamp(a/.171), my=-.174-.055*sin(m*2.9)
    const mz=.783+.136*sqrt(max(0,1-((m*.171-.113)/.176)**2-((my+.163)/.141)**2))
    head=cut(head,length(a-.171*m,h-my,b-mz+.003)-.023,.01)
    for(let j=0;j<2;j++){
      const q=clamp((a-.54)/.18), wx=.54+.18*q
      const wy=-.138-.093*j+(.04-.062*j)*q
      const wz=.509+.242*sqrt(max(0,1-((wx-.407)/.411)**2-((wy+.176)/.288)**2))
      head=cut(head,length(a-wx,h-wy,b-wz)-.021,.012)
    }
  }
  return join(head,body,.092)
}

function vessel(x,y,z) {
  const r=sqrt(x*x+z*z)
  let v=oval(r,y+.297,0,1.076,1.149,1)
  v=join(v,max(r-.526-.163*(y-.89),y-1.21),.18)
  v=join(v,length(r-.51,y-1.19,0)-.109,.028)
  v=cut(v,join(oval(r,y+.278,0,.931,.92,1),max(r-.414-.13*(y-.89),-y),.21),.026)
  return cut(v,1.27+y,.042)
}

function cube(x,y,z) {
  const a=abs(x)-.781, b=abs(y)-.781, c=abs(z)-.781
  return length(max(0,a),max(0,b),max(0,c))+min(0,max(a,b,c))-.247
}

export const shapes={
  cat: [kitten, .019],
  sphere: [(x,y,z)=>length(x,y,z)-1.16, .0195],
  cube: [cube,.022],
  ring: [(x,y,z)=>length(sqrt(x*x+y*y)-.831,z,0)-.419,.021],
  vase: [vessel,.022],
}
export function handmade(field,name) {
  return (x,y,z) => {
    const d=field(x,y,z)
    if(abs(d)>.1 || name!=='cat' && name!=='vase') return d
    const k=name==='vase'?sin(68*y+.9*sin(6*x+z))*.004:0
    return d+k+.005*sin(8*x+4*z)*cos(10*y-3*x)*sin(6*z+3*y)+
      .0023*sin(22*x+8*y)*cos(19*y+5*z)*sin(14*z+7*x)
  }
}
