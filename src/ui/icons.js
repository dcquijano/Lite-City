/** Vector weapon silhouettes (inline SVG, tinted with currentColor). */
const wrap = (body) => `<svg viewBox="0 0 120 48" xmlns="http://www.w3.org/2000/svg" fill="currentColor" aria-hidden="true">${body}</svg>`;

export const WEAPON_SVG = {
  fist: wrap(
    '<path d="M30 30c0-8 2-14 8-16 2-5 8-6 11-3 3-3 9-3 12 1 4-2 9 0 10 5 6 1 9 6 8 13l-2 9c-1 4-4 6-8 6H42c-8 0-12-6-12-15z"/>' +
    '<path d="M44 14v10M56 12v11M68 14v10" stroke="#000" stroke-opacity=".35" stroke-width="1.6" fill="none"/>',
  ),
  bat: wrap('<path d="M8 41 78 17c6-3 14-8 22-6 6 2 9 8 6 13-3 5-10 6-17 6L14 47c-3 1-8-2-6-6z"/>'),
  pistol: wrap(
    '<path d="M18 14h76c3 0 5 2 5 5v6H72l-3 4h-9l-2 17c0 2-2 3-4 3H43c-2 0-3-1-3-3l4-17H18c-2 0-3-1-3-3v-8c0-2 1-4 3-4z"/>' +
    '<rect x="24" y="17" width="44" height="3" fill="#000" fill-opacity=".3"/>',
  ),
  smg: wrap(
    '<path d="M6 17h18l4-3h52l6 3h24v10H92l-4 3H66l-3 6h-8l-4 12H40l4-12h-4l-8-6H6z"/>' +
    '<rect x="42" y="30" width="9" height="16" rx="1"/>',
  ),
  shotgun: wrap(
    '<path d="M4 29l24-9h58l12-5h16v6h-14l-6 4H34l-28 12c-3 1-4 0-4-3z"/>' +
    '<rect x="52" y="26" width="26" height="6" rx="2" fill="#000" fill-opacity=".3"/>',
  ),
};

export const weaponIcon = (id) => WEAPON_SVG[id] || WEAPON_SVG.fist;
