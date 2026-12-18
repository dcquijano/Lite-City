import { GeoBuilder } from '../utils/GeoBuilder.js';

const navy = 0x12334d, teal = 0x008997, lime = 0xe2fa4c;
const dark = 0x19212c, metal = 0x99a9b7, white = 0xf9ffff;

// The lettering and pulse line share the body material. Mirror the horizontal
// layout on the opposite side so both flanks read left to right.
function livery(b, s) {
  const point = (u, v) => [s * 1.128, 1.67 + v, -1.04 - s * u];
  const mark = (x, y, w, h) => b.quad(point(x, y), point(x+w, y), point(x+w, y+h), point(x, y+h), navy);
  mark(-1.42, .11, .85, .28);
  mark(-1.135, -.17, .28, .85);
  const letters = ['111 1   1 111', '1   11 11 1  ', '111 1 1 1 111', '1   1   1   1', '111 1   1 111'];
  for (const [row, line] of letters.entries()) {
    for (const run of line.matchAll(/1+/g)) {
      mark(-.25 + run.index * .121, .39 - row * .106, run[0].length * .121, .106);
    }
  }
  const pulse = [[-.35,0], [.04,0], [.16,.065], [.3,-.07], [.41,.22], [.55,-.17], [.7,0], [1.4,0]];
  for (let i = 1; i < pulse.length; i++) {
    const [x, y] = pulse[i-1], [u, v] = pulse[i];
    b.quad(point(x,y-.055), point(u,v-.055), point(u,v), point(x,y), teal);
  }
}

export function ambulance(b, glass, paint, head, tail, rev, left, right) {
  // The two shared strobe geometries flash the cab, flanks and rear together.
  const red = new GeoBuilder(), blue = new GeoBuilder();
  b.box(0,.34,0,1.57,.65,5.53,dark,{bottom:true});
  b.box(0,.47,.12,2.04,.5,2.33,paint);
  b.box(0,.47,-2.48,2.19,.5,.61,paint);
  b.box(0,.47,2.63,2.02,.5,.43,paint);

  // Tall patient compartment with roof cap and air-conditioning vents.
  b.box(0,.94,-1.04,2.24,1.64,3.5,paint,{bottom:true});
  b.taper(0,2.58,-1.04,2.24,3.5,2.08,3.37,.09,paint);
  b.box(0,2.67,-.83,.97,.11,.95,metal);
  for (let i=0; i<7; i++) b.box(0,2.78,-1.15+i*.105,.79,.008,.045,navy);
  b.box(0,.47,-2.8,2.24,.19,.26,dark);
  b.box(0,.66,-2.85,2.19,.033,.15,metal);

  // Cab roof, raked glass, protective bumper and radiator.
  b.box(0,.93,1.765,2.07,.32,2.17,paint);
  b.taper(0,1.25,1.765,2.07,2.17,1.97,2.06,.1,paint,-.02);
  b.taper(0,1.35,1.47,1.97,1.59,1.8,1.16,.81,paint,-.215);
  glass.taper(0,1.39,2.256,1.86,.033,1.67,.033,.72,white,-.38);
  b.taper(0,2.16,1.264,1.9,1.2,1.81,1.11,.09,paint);
  b.box(0,2.25,1.31,1.41,.07,.31,dark);
  b.box(0,2.32,1.31,.2,.13,.27,metal);
  b.box(0,.53,2.81,2.11,.22,.24,navy);
  b.box(0,.88,2.855,1.08,.39,.045,dark);
  for (let i=0; i<4; i++) b.box(0,.91+i*.09,2.886,1.04,.024,.022,metal);
  b.box(0,1.018,2.9,.24,.055,.025,lime);

  for (const s of [-1,1]) {
    const signal = s > 0 ? left : right, strobe = s > 0 ? red : blue;
    // Glazing follows the taper of the windshield and A-pillars.
    const window = [[.987,1.39,.85],[.987,1.39,2.12],[.91,2.09,1.74],[.91,2.09,.85]];
    if (s > 0) window.reverse();
    glass.quad(...window.map(([x,y,z]) => [s*x,y,z]), white);
    b.box(s*1.037,1.24,.956,.037,.05,.23,dark);
    b.box(s*1.06,1.45,1.93,.34,.05,.07,navy);
    b.box(s*1.22,1.41,1.93,.15,.25,.115,dark);
    b.box(s*1.22,1.425,1.868,.125,.215,.016,metal);
    b.box(s*.773,.98,2.85,.427,.23,.076,navy);
    head.box(s*.737,1.013,2.899,.3,.137,.035,white);
    signal.box(s*.93,1.013,2.899,.07,.137,.035,white);
    b.box(s*.389,2.32,1.31,.545,.14,.29,s>0 ? 0x9c1839 : 0x1556ac);
    strobe.box(s*.389,2.32,1.31,.555,.15,.305,white);

    for (const z of [-1.65,1.85]) {
      b.taper(s*1.026,.88,z,.19,1.25,.174,1,.13,navy);
    }
    b.box(s*1.081,.439,.039,.17,.08,2.165,metal);
    b.box(s*1.12,1.035,-1.04,.022,.215,3.5,teal);
    b.box(s*1.12,1.26,-1.04,.022,.057,3.5,lime);
    b.box(s*1.038,1.035,1.78,.019,.173,2.13,teal);
    for (let i=0; i<6; i++) b.box(s*1.135,1.045,-2.636+i*.58,.013,.195,.27,lime);
    for (const z of [-2.57,.49]) {
      b.box(s*1.12,2.348,z,.042,.184,.36,dark);
      strobe.box(s*1.149,2.37,z,.025,.14,.31,white);
    }
    livery(b,s);

    // Split loading doors, chevrons, handles, hinges and stacked lights.
    b.box(s*.413,.697,-2.8,.825,1.654,.043,navy);
    b.box(s*.413,.72,-2.829,.77,1.605,.025,paint);
    b.box(s*.413,1.558,-2.843,.655,.631,.013,dark);
    glass.box(s*.413,1.59,-2.856,.59,.56,.016,white);
    for (let i=0; i<4; i++) {
      const y=.74+i*.13;
      const pts=[[.032,y],[.795,y+.25],[.795,y+.38],[.032,y+.13]];
      if (s>0) pts.reverse();
      b.quad(...pts.map(([x,h])=>[s*x,h,-2.848]), i%2 ? lime : teal);
    }
    b.box(s*.143,1.296,-2.858,.172,.055,.038,dark);
    for (const y of [.85,1.305,2.079]) b.box(s*.81,y,-2.853,.073,.09,.047,metal);
    b.box(s*.968,.72,-2.812,.197,.676,.073,navy);
    tail.box(s*.968,.93,-2.861,.155,.252,.036,white);
    rev.box(s*.968,.774,-2.861,.155,.12,.036,white);
    signal.box(s*.968,1.214,-2.861,.155,.125,.036,white);
    b.box(s*.794,2.363,-2.805,.55,.17,.074,dark);
    strobe.box(s*.794,2.379,-2.856,.501,.14,.049,white);
  }
  return { sirenR: red.build(), sirenB: blue.build() };
}
