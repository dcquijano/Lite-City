import { HARBOR } from '../world/HarborStart.js';
import { RUNWAY } from '../world/CityLayout.js';

const east = Math.PI / 2, west = -east;
const drive = (x, z, label, extra) => ({ x, z, label, mode: 'drive', radius: 9, ...extra });
const park = (x, z, label, extra) => ({ x, z, label, mode: 'park', radius: 5.5, hold: 1.6, ...extra });
const walk = (x, z, label, extra) => ({ x, z, label, mode: 'walk', radius: 2.7, hold: 0.75, ...extra });

/** Each row is one story beat. A nested array allows stops in any order. */
export function coastJobs() {
  const jobs = [
    {
      id: 'solara', name: 'Opening Night', icon: 'S', difficulty: 1, reward: 1200, limit: 165,
      brief: 'The pier opens in minutes. Bring the crew their passes and start the light show.',
      start: { ...HARBOR, x: HARBOR.x - 3 }, effect: 'celebrate',
      stages: [
        park(-254, 213.5, 'Pull over at the Solara wheel'),
        walk(-254, 232, 'Hand over the passes at the ticket booth'),
        walk(-241, 221, 'Join the crew on the boardwalk'),
      ],
    },
    {
      id: 'freight', name: 'Longshore Shift', icon: 'L', difficulty: 2, reward: 1650, limit: 205,
      brief: 'Collect the manifest at the freight depot. Check both cranes on foot before the ship leaves.',
      start: { x: 245, z: 74, yaw: east },
      stages: [
        park(284, 114, 'Pick up the cargo manifest'),
        park(314, 213, 'Park between the orange cranes'),
        [walk(275, 234, 'Check the west crane'), walk(355, 234, 'Check the east crane')],
        walk(315, 257, 'Sign off at the water’s edge'),
      ],
    },
    {
      id: 'coldchain', name: 'Cold Chain', icon: 'C', difficulty: 3, reward: 2350, limit: 150, fragile: true,
      brief: 'A clinic needs the last refrigerated shipment. Keep the case intact on the run to St. Marina.',
      start: { x: 385, z: -144, yaw: west },
      stages: [
        park(354, -90, 'Load the cooler at Port Cobre'),
        drive(210, -70, 'Cross the Eastway interchange'),
        park(-136.5, 35, 'Stop at St. Marina Hospital'),
        walk(-109, 40.5, 'Carry the case to reception'),
      ],
    },
    {
      id: 'pacific', name: 'Clear for Takeoff', icon: 'A', difficulty: 3, reward: 2400, limit: 175, effect: 'flyby',
      brief: 'Check both ends of the airstrip, then clear the taxiway for the Pacific flyover.',
      start: { x: -35, z: -486, yaw: east },
      stages: [
        drive(0, -490, 'Enter the west taxiway'), park(0, RUNWAY.z, 'Test the threshold lights'),
        drive(205, RUNWAY.z, 'Pass the center lights at 85 km/h', { minSpeed: 85 }),
        drive(420, RUNWAY.z, 'Take the east exit'),
        park(420, -490, 'Clear the strip and stop on the service road'),
      ],
    },
    {
      id: 'crown', name: 'Crown Circuit', icon: 'R', difficulty: 4, reward: 2900, limit: 162, type: 'race',
      brief: 'Run the expressway, wind between the glass towers and bring it home along the coast.',
      start: { x: -354, z: 175, yaw: Math.PI },
      points: [[-350, 70], [-350, -140], [-350, -350], [-140, -350], [-140, -280],
        [0, -280], [0, -350], [210, -350], [210, -140], [350, -140], [350, 0], [350, 210],
        [140, 210], [-70, 210], [-280, 210], [-350, 210]].map(([x, z]) => ({ x, z })),
    },
    {
      id: 'lastlight', name: 'Last Light', icon: '★', difficulty: 5, reward: 4100, limit: 280, effect: 'celebrate',
      brief: 'Bring three live feeds online in any order. Make it back to Solara for the festival finale.',
      start: { x: -105, z: -354, yaw: east },
      stages: [
        [park(36, -346, 'Sync the Crown rooftop feed'), park(175, -486, 'Link the control tower'),
          park(350, 144, 'Connect the port relay')],
        drive(-210, 210, 'Return along Bayside Harbor'), park(-231, 213, 'Park at the festival gate'),
        walk(-249, 221, 'Cue the show from the boardwalk'),
      ],
    },
  ];
  return jobs.map(job => ({ type: 'coast', needsVehicle: true, travel: true, ...job }));
}

/** Optional side-story rescue mission (Last Ferry) kept separate from the 16-mission campaign order. */
export function lastFerryMission() {
  return {
    id: 'lastferry', name: 'Last Ferry', type: 'lastferry', icon: '⚓', difficulty: 4, reward: 3200, limit: 210,
    effect: 'celebrate', needsVehicle: false, travel: false, bonus: true, totalPassengers: 6,
    brief: 'A coastal squall stranded commuters at Bayside Marina. Pick up passengers by Coastliner bus or board the mission boat at the wet dock.',
    start: { x: 105, z: 214.4, yaw: east },
    wetDock: { x: 105, z: 268, yaw: Math.PI },
    routes: {
      bus: {
        label: 'Coastliner Bus',
        pickups: [
          { id: 'marina_bus', x: 105, z: 214.4, radius: 6.0, hold: 1.5, passengers: 3, label: 'Board 3 commuters at Marina Pier (Bus)' },
          { id: 'bayside_bus', x: -35, z: 214.4, radius: 6.0, hold: 1.5, passengers: 3, label: 'Board 3 commuters at Bayside Pier (Bus)' },
        ],
        dropoff: { id: 'shelter_bus', x: -175, z: 214.4, radius: 6.2, hold: 1.5, label: 'Drop off rescued passengers at Harbor West Shelter' },
        confirm: { id: 'confirm_bus', x: -175, z: 222, radius: 4.0, hold: 0.5, mode: 'walk', label: 'Confirm everyone is inside the storm shelter' },
      },
      boat: {
        label: 'Wet Dock Boat',
        board: { id: 'board_boat', x: 105, z: 268, radius: 4.5, label: 'Board the mission boat at the wet dock (On foot)' },
        pickups: [
          { id: 'east_pier_boat', x: 140, z: 274, radius: 7.5, hold: 1.2, passengers: 3, label: 'Rescue 3 commuters from flooded East Pier (Boat)' },
          { id: 'bayside_boat', x: -35, z: 274, radius: 7.5, hold: 1.2, passengers: 3, label: 'Rescue 3 commuters from Bayside Shoal (Boat)' },
        ],
        dropoff: { id: 'shelter_boat', x: -175, z: 268, radius: 7.5, hold: 1.2, label: 'Dock at Harbor West Pier' },
        confirm: { id: 'confirm_boat', x: -175, z: 222, radius: 4.0, hold: 0.5, mode: 'walk', label: 'Escort passengers into Harbor West Shelter' },
      },
    },
    stages: [
      [park(105, 214.4, 'Pick up stranded passengers at Marina Pier'), park(-35, 214.4, 'Check Bayside Pier shelter')],
      park(-175, 214.4, 'Deliver passengers safely to Harbor West Shelter'),
      walk(-175, 222, 'Confirm everyone is inside the storm shelter'),
    ],
  };
}
