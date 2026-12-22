export function handArt(x:number,y:number,side:number,scale:number,roll:number,pressed:number) {
  const p=pressed
  const fold=[[-39,-37,6],[-23,-50,8],[-4,-55,9],[16,-48,8]].map(([cx,cy,r])=>
    `<g transform="translate(${cx} ${cy})" opacity="${p}">
      <rect x="${-r}" y="0" rx="${r}" width="${r*2}" height="${12+21*p}" fill="#ffe6ce" stroke="#9f593c" stroke-width="1.5"/>
      <path d="M-4 9 q4 -2 8 0" fill="none" stroke="#c38360" stroke-width="1.3"/>
    </g>`).join('')
  return `<g transform="translate(${x} ${y}) rotate(${roll}) scale(${scale*side} ${scale})" stroke-linecap="round" stroke-linejoin="round">
    <path d="M-24 61 Q-25 44 -35 26 Q-43 12 -43 -10 L-48 ${-47+17*p} C-49 ${-59+17*p} -37 ${-60+17*p} -34 ${-50+17*p}
      L-27 -22 L-33 ${-73+34*p} C-34 ${-87+42*p} -19 ${-87+42*p} -17 ${-75+34*p} L-11 -29 L-13 ${-88+42*p}
      C-13 ${-102+42*p} 4 ${-102+42*p} 5 ${-88+42*p} L7 -30 L12 ${-78+34*p} C14 ${-92+42*p} 30 ${-89+42*p} 29 ${-76+34*p} L25 -17 Q26 -8 30 -12
      L42 -30 C51 -43 65 -32 56 -19 L40 12 Q35 27 22 39 L20 61
      Q0 68 -24 61Z" stroke="#9f593c" stroke-width="2.1" fill="#f6d9be" fill-opacity="${.9-pressed*.36}"/>
    <g stroke="#bc7958" fill="none" stroke-width="1.65" opacity=".8">
      <path d="M27 -9 Q4 1 9 29 M-32 -9 Q-10 -18 12 -8 M-25 2 Q-16 6 -12 17 M-15 44 Q0 40 14 44"/>
      <path opacity="${1-p}" d="M-44 -34 l8 -1 M-28 -53 l10 -1 M-9 -63 h10 M15 -55 l10 1"/>
    </g>
    ${fold}
    <ellipse rx="25" ry="29" cy="7" fill="#e77538" fill-opacity="${.12+.28*pressed}" stroke="#be552d" stroke-width="2.1" stroke-dasharray="${pressed>.05?'none':'4 5'}"/>
    <circle r="5.3" cy="7" fill="#c65a31" stroke="#fff5e9" stroke-width="2.2"/>
  </g>`
}

export function palmCard() {
  return `<svg viewBox="0 0 208 105" aria-hidden="true">
    ${handArt(47,47,1,.395,-6,1)}
    ${handArt(157,47,1,.395,-6,0)}
    <path d="M89 44 h30 l-6 -6 m6 6 l-6 6" fill="none" stroke="#b6512c" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
    <g fill="#644334" font-size="12" font-weight="500" text-anchor="middle">
      <text x="47" y="89">弯指抓住</text>
      <text x="158" y="89">伸直松开</text>
    </g>
  </svg>`
}
