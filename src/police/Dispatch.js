// Each tier reserves vehicles by type so passing patrol cars cannot crowd out
// reinforcements. New units arrive in the order listed, one per dispatch.
export const DISPATCH = [
  { unit: 'police', officers: 0, speed: 0,    fleet: {} },
  { unit: 'police', officers: 2, speed: 0.55, fleet: { police: 1 } },
  { unit: 'police', officers: 2, speed: 0.75, fleet: { police: 2 } },
  { unit: 'police', officers: 3, speed: 0.88, fleet: { police: 3 } },
  { unit: 'swat',   officers: 5, speed: 0.97, fleet: { swat: 2, police: 3 } },
  { unit: 'swat',   officers: 6, speed: 1,    fleet: { swat: 4, police: 3 } },
  { unit: 'army',   officers: 8, speed: 1,    fleet: { tank: 2, swat: 4, police: 2 } },
];

export const MAX_WANTED = DISPATCH.length - 1;
