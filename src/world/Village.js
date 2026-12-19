// Common survey for physics contacts, the atlas, GPS and the shoreline mesh.
export const villageRoads=[
  [{x:-280,z:210},{x:-280,z:340},{x:-280,z:393},{x:-280,z:407}],
  [{x:-318,z:340},{x:-280,z:340},{x:-237,z:340}],
  [{x:-318,z:393},{x:-280,z:393},{x:-242,z:393}],
];
export const villagePier={x:-225,z0:327,z1:335,w:14};
export function hill(z){
  return .42+Math.min(1,Math.max(0,(z-348)/37))*10;
}
export function villageHeight(x,z){
  if(z<217||z>417||x< -330||x> -218)return 0;
  if(z<325)return Math.abs(x+280)<=6?.12+.3*Math.min(1,(z-217)/14):0;
  if(x> -230)return z>=327&&z<=335?.42:0;
  return hill(z);
}
export function villageStreet(x,z){
  return !!villageHeight(x,z)&&(Math.abs(x+280)<5||Math.abs(z-340)<4||Math.abs(z-393)<4);
}
