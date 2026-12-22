import { CanvasTexture, Color, DataTexture, DoubleSide, LinearFilter, RedFormat, RepeatWrapping, ShaderMaterial } from 'three'

function noiseTile() {
  const tile=new Uint8Array(256*256)
  let seed=5731
  for(let i=0;i<tile.length;i++){
    seed=(seed*16807)%2147483647
    tile[i]=seed%256
  }
  const tex=new DataTexture(tile,256,256,RedFormat)
  tex.wrapS=tex.wrapT=RepeatWrapping
  tex.magFilter=tex.minFilter=LinearFilter
  tex.needsUpdate=true
  return tex
}

export function clayMaterial() {
  return new ShaderMaterial({
    uniforms:{base:{value:new Color()},grain:{value:noiseTile()}},
    side:DoubleSide,
    vertexShader:`
      attribute float shade;
      varying float ao;
      varying vec3 local;
      varying vec3 vn;
      varying vec3 viewPoint;
      void main(){
        local=position;
        viewPoint=(modelViewMatrix*vec4(position,1.)).xyz;
        vn=normalMatrix*normal;
        ao=shade;
        gl_Position=projectionMatrix*vec4(viewPoint,1.);
      }`,
    fragmentShader:`
      varying vec3 vn;
      varying vec3 viewPoint;
      varying vec3 local;
      varying float ao;
      uniform vec3 base;
      uniform sampler2D grain;
      float clayNoise(vec3 p){
        vec2 q=p.xy+vec2(37.,17.)*floor(p.z);
        float a=texture2D(grain,(q+.5)/256.).r;
        float b=texture2D(grain,(q+vec2(37.,17.)+.5)/256.).r;
        return mix(a,b,fract(p.z))-.5;
      }
      void main(){
        vec3 p=local;
        float sand=clayNoise(p*180.);
        float mid=clayNoise(p*49.);
        float soft=clayNoise(p*9.);
        vec3 n=normalize(vn)*(gl_FrontFacing?1.:-1.);
        vec3 light=normalize(vec3(-.70,.91,.59));
        float grit=sand*.145+mid*.069+soft*.062;
        float wrap=clamp((dot(n,light)+grit+.36)/1.36,0.,1.);
        float diffuse=pow(wrap,.83);
        float bounce=max(0.,-n.y);
        float rim=pow(1.-max(0.,n.z),3.);
        float sheen=pow(max(0.,dot(n,normalize(light+vec3(0,0,1)))),9.);
        float contact=1.-.32*exp(-max(0.,p.y+1.31)*10.);
        vec3 tint=mix(vec3(.61,.50,.47),vec3(1.08,1.09,1.10),diffuse);
        vec3 rgb=base*(tint+.045*bounce+.048*n.y);
        rgb+=vec3(1.,.90,.80)*(.138*sheen+.10*rim*(.6+n.y*.42));
        rgb+=vec3(.028,.021,.015)*bounce;
        rgb*=mix(vec3(.19,.12,.09),vec3(1.),pow(ao,.79))*contact;
        // The preset's baked occlusion cannot see a freshly made hollow.
        // Use the change of normal per unit surface distance for soft relief.
        vec3 dx=dFdx(viewPoint), dy=dFdy(viewPoint);
        float bend=(dot(dx,dFdx(n))+dot(dy,dFdy(n)))/max(dot(dx,dx)+dot(dy,dy),1.e-9);
        rgb*=1.-.135*smoothstep(.4,5.,-bend)+.032*smoothstep(1.3,5.,bend);
        rgb+=(sand*.077+mid*.036+soft*.027)*(.3+.7*ao);
        gl_FragColor=vec4(rgb,1.);
      }`
  })
}

// Project the low vertices onto the work surface. Three blur radii give the
// contact edge, indirect shadow and diffuse cast shadow without a shadow pass.
export function shadowTexture() {
  const ink=document.createElement('canvas'), paper=document.createElement('canvas')
  const n=384
  ink.width=ink.height=paper.width=paper.height=n
  const ctx=ink.getContext('2d')!, dest=paper.getContext('2d')!
  const tex=new CanvasTexture(paper)
  function draw(points: Float32Array, floor: number, yaw: number) {
    const ca=Math.cos(yaw),sa=Math.sin(yaw)
    dest.clearRect(0,0,n,n)
    for(const [h,blur,opacity,dx] of [[3,19,.19,.32],[.38,8,.24,.15],[.09,2.6,.45,.0]]){
      ctx.clearRect(0,0,n,n)
      for(let i=0;i<points.length;i+=3){
        const y=points[i+1]-floor
        if(y>h) continue
        const x=points[i]+dx*y*ca,z=points[i+2]-dx*y*sa
        ctx.fillRect((x+3)*64-1,(3-z)*64-1,2.3,2.3)
      }
      dest.globalAlpha=opacity
      dest.filter='blur('+blur+'px)'
      dest.drawImage(ink,0,0)
    }
    tex.needsUpdate=true
  }
  return {tex,draw}
}

export function floorMaterial(tex: CanvasTexture) {
  return new ShaderMaterial({
    uniforms:{shadow:{value:tex},grid:{value:1},opacity:{value:1}},
    transparent:true,depthWrite:false,
    vertexShader:`
      varying vec2 p;
      void main(){
        p=position.xy;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec2 p;
      uniform float grid,opacity;
      uniform sampler2D shadow;
      void main(){
        vec2 g=p/.32;
        vec2 w=max(fwidth(g),vec2(.001));
        vec2 s=abs(fract(g-.5)-.5)/w;
        float line=(1.-smoothstep(.0,.84,min(s.x,s.y)));
        float radius=length(p);
        float fade=1.-smoothstep(1.5,5.8,radius);
        float ink=grid*line*fade*.109;
        float shade=texture2D(shadow,.5+p/6.).a*(1.-smoothstep(2.95,3.,max(abs(p.x),abs(p.y))));
        gl_FragColor=vec4(.254,.182,.135,(shade+(1.-shade)*ink)*opacity);
      }`
  })
}
