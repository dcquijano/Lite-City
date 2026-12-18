// Each tier reserves vehicles by type so passing patrol cars cannot crowd out
// reinforcements. New units arrive in the order listed, one per dispatch.
// `roadblocks` and `checkpoints` are the barricades kept ahead of the player, and `heli` is the
// aircraft shadowing them. Roadblocks lay a spike strip in front of them. Checkpoints are army posts.
export const DISPATCH = [
  { unit: 'police', officers: 0, speed: 0,    fleet: {},                                roadblocks: 0, checkpoints: 0, heli: null },
  { unit: 'police', officers: 2, speed: 0.55, fleet: { police: 1 },                     roadblocks: 0, checkpoints: 0, heli: null },
  { unit: 'police', officers: 2, speed: 0.75, fleet: { police: 2 },                     roadblocks: 0, checkpoints: 0, heli: null },
  { unit: 'police', officers: 3, speed: 0.88, fleet: { police: 3 },                     roadblocks: 1, checkpoints: 0, heli: null },
  { unit: 'swat',   officers: 5, speed: 0.97, fleet: { swat: 2, police: 3 },            roadblocks: 2, checkpoints: 0, heli: 'police' },
  { unit: 'swat',   officers: 6, speed: 1,    fleet: { swat: 4, police: 3 },            roadblocks: 2, checkpoints: 0, heli: 'police' },
  { unit: 'army',   officers: 8, speed: 1,    fleet: { tank: 2, swat: 4, police: 2 },   roadblocks: 1, checkpoints: 1, heli: 'army' },
];

export const MAX_WANTED = DISPATCH.length - 1;
