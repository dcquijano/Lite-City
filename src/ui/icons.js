/** Original inline SVG icon set (weapons, HUD badges, menu tabs, weather, emblem). */
const wWrap = (body) => `<svg viewBox="0 0 120 48" xmlns="http://www.w3.org/2000/svg" fill="currentColor" aria-hidden="true">${body}</svg>`;
const iWrap = (body, vb = '0 0 24 24') => `<svg viewBox="${vb}" xmlns="http://www.w3.org/2000/svg" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const WEAPON_SVG = {
  cannon: wWrap(
    '<path d="M7 26h13l9-13h12V8h14v5h6l7 4h35v-2h11v9h-11v-2H69l-3 4h16l9 7H5z"/>' +
    '<path d="M9 35h78L76 44H20z"/><path d="M23 39h51" stroke="#000" stroke-opacity=".35" stroke-width="3"/>',
  ),
  fist: wWrap(
    '<path d="M30 30c0-8 2-14 8-16 2-5 8-6 11-3 3-3 9-3 12 1 4-2 9 0 10 5 6 1 9 6 8 13l-2 9c-1 4-4 6-8 6H42c-8 0-12-6-12-15z"/>' +
    '<path d="M44 14v10M56 12v11M68 14v10" stroke="#000" stroke-opacity=".35" stroke-width="1.6" fill="none"/>',
  ),
  bat: wWrap('<path d="M8 41 78 17c6-3 14-8 22-6 6 2 9 8 6 13-3 5-10 6-17 6L14 47c-3 1-8-2-6-6z"/>'),
  pistol: wWrap(
    '<path d="M18 14h76c3 0 5 2 5 5v6H72l-3 4h-9l-2 17c0 2-2 3-4 3H43c-2 0-3-1-3-3l4-17H18c-2 0-3-1-3-3v-8c0-2 1-4 3-4z"/>' +
    '<rect x="24" y="17" width="44" height="3" fill="#000" fill-opacity=".3"/>',
  ),
  smg: wWrap(
    '<path d="M6 17h18l4-3h52l6 3h24v10H92l-4 3H66l-3 6h-8l-4 12H40l4-12h-4l-8-6H6z"/>' +
    '<rect x="42" y="30" width="9" height="16" rx="1"/>',
  ),
  shotgun: wWrap(
    '<path d="M4 29l24-9h58l12-5h16v6h-14l-6 4H34l-28 12c-3 1-4 0-4-3z"/>' +
    '<rect x="52" y="26" width="26" height="6" rx="2" fill="#000" fill-opacity=".3"/>',
  ),
  minigun: wWrap(
    '<path d="M6 21h18l6-5h28l4 4h48v8H62l-4 4H40l-4 9H24l4-9H16l-10-4z"/>' +
    '<rect x="34" y="29" width="16" height="12" rx="2"/>' +
    '<path d="M64 22h44M64 26h44" stroke="#000" stroke-opacity=".4" stroke-width="1.8"/>',
  ),
  bazooka: wWrap(
    '<path d="M4 17l7-2v18l-7-2zM11 19h84l6-3v16l-6-3H11z"/>' +
    '<path d="M101 20l13 4-13 4z"/>' +
    '<rect x="44" y="29" width="7" height="11" rx="1"/><rect x="68" y="13" width="6" height="6" rx="1"/>',
  ),
  plasma: wWrap(
    '<path d="M8 22l18-7h66l16 4v7l-16 4H66l-5 12H48l4-12H26L8 27z"/>' +
    '<rect x="58" y="19" width="32" height="4" rx="2" fill="#32ebff"/>' +
    '<rect x="36" y="11" width="18" height="4" rx="1"/>',
  ),
};

export const UI_SVG = {
  water: '<svg viewBox="0 0 108 42" fill="none" stroke="#81e2fa" stroke-width="3.5" stroke-linecap="round" aria-hidden="true">' +
    '<path d="M46 10q6 6 12 0t12 0 12 0 12 0 12 0M46 21q6 6 12 0t12 0 12 0 12 0 12 0M46 32q6 6 12 0t12 0 12 0 12 0 12 0"/></svg>',
  play: iWrap('<path d="M6 4.8a1 1 0 0 1 1.5-.9l12 7.2a1 1 0 0 1 0 1.8l-12 7.2a1 1 0 0 1-1.5-.9Z" fill="currentColor"/>'),
  resume: iWrap('<path d="M4 5v5h5"/><path d="M4 10a8.5 8.5 0 1 1 1 7M12 7v5l3 2"/>'),
  credits: iWrap('<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7v.25"/>'),
  sunset: iWrap('<path d="M2 16h20M5 20h14M12 3v6m-3-3 3 3 3-3M7 16a5 5 0 0 1 10 0M4 9l1.5 1.5M20 9l-1.5 1.5"/>'),
  star: '<svg viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path d="M12 2.4l2.92 5.92 6.53.95-4.72 4.6 1.11 6.5L12 17.3l-5.84 3.07 1.11-6.5-4.72-4.6 6.53-.95L12 2.4z" fill="currentColor"/></svg>',
  heart: iWrap('<path d="M12 21s-7-4.5-9.2-8.7C1.2 9.2 2.8 5.5 6.4 5.5c2 0 3.6 1.1 5.6 3.2 2-2.1 3.6-3.2 5.6-3.2 3.6 0 5.2 3.7 3.6 6.8C19 16.5 12 21 12 21z" fill="currentColor" stroke="none"/>'),
  shield: iWrap('<path d="M12 3l8 3v6c0 4.8-3.4 8.2-8 9.5C7.4 20.2 4 16.8 4 12V6l8-3z" fill="currentColor" stroke="none"/>'),
  bolt: iWrap('<path d="M13 2L4.5 13.5H11l-1 8.5 8.5-11.5H12l1-8.5z" fill="currentColor" stroke="none"/>'),
  map: iWrap('<polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21"/><line x1="9" y1="3" x2="9" y2="18"/><line x1="15" y1="6" x2="15" y2="21"/>'),
  mission: iWrap('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><line x1="12" y1="3" x2="12" y2="6"/><line x1="12" y1="18" x2="12" y2="21"/>'),
  shop: iWrap('<path d="M3 9l1.5-5h15L21 9"/><path d="M4 9v10a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9"/><path d="M9 14h6"/>'),
  stats: iWrap('<line x1="6" y1="20" x2="6" y2="12"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="18" y1="20" x2="18" y2="9"/>'),
  settings: iWrap('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>'),
  controls: iWrap('<rect x="2" y="6" width="20" height="12" rx="2"/><line x1="6" y1="10" x2="6.01" y2="10"/><line x1="10" y1="10" x2="10.01" y2="10"/><line x1="14" y1="10" x2="14.01" y2="10"/><line x1="18" y1="10" x2="18.01" y2="10"/><line x1="7" y1="14" x2="17" y2="14"/>'),
  warn: iWrap('<path d="M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>'),
  pin: iWrap('<path d="M12 21s-6-5.4-6-10a6 6 0 1 1 12 0c0 4.6-6 10-6 10z"/><circle cx="12" cy="11" r="2.2"/>'),
  radio: iWrap('<path d="M4.9 19.1a10 10 0 0 1 0-14.2M7.8 16.2a6 6 0 0 1 0-8.4M16.2 7.8a6 6 0 0 1 0 8.4M19.1 4.9a10 10 0 0 1 0 14.2"/><circle cx="12" cy="12" r="2" fill="currentColor"/>'),
  wrench: iWrap('<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.7-3.7a6 6 0 0 1-7.9 7.9l-6.9 6.9a2.1 2.1 0 0 1-3-3l6.9-6.9a6 6 0 0 1 7.9-7.9l-3.7 3.7z"/>'),
  // Weather icons
  sun: iWrap('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'),
  moon: iWrap('<path d="M20.5 14.5A8.5 8.5 0 1 1 9.5 3.5a6.8 6.8 0 0 0 11 11z"/>'),
  cloud: iWrap('<path d="M17.5 19H7a4.5 4.5 0 0 1-.4-9A6 6 0 0 1 18.2 11 3.8 3.8 0 0 1 17.5 19z"/>'),
  rain: iWrap('<path d="M17.5 15H7a4.2 4.2 0 0 1-.4-8.4A5.6 5.6 0 0 1 17.8 7.5 3.6 3.6 0 0 1 17.5 15z"/><line x1="8" y1="18" x2="7" y2="21"/><line x1="12.5" y1="18" x2="11.5" y2="21"/><line x1="17" y1="18" x2="16" y2="21"/>'),
  storm: iWrap('<path d="M17.5 14.5H7a4.2 4.2 0 0 1-.4-8.4A5.6 5.6 0 0 1 17.8 7 3.6 3.6 0 0 1 17.5 14.5z"/><polyline points="13 14.5 10.5 18.5 13.5 18.5 11 22"/>'),
  fog: iWrap('<path d="M17 13H7a4 4 0 0 1-.4-8A5.2 5.2 0 0 1 17.2 6 3.4 3.4 0 0 1 17 13z"/><line x1="4" y1="17" x2="20" y2="17"/><line x1="6" y1="20.5" x2="18" y2="20.5"/>'),
  // Desktop actions
  download: iWrap('<path d="M12 3v12"/><polyline points="7 10 12 15 17 10"/><path d="M4 19h16"/>'),
  refresh: iWrap('<path d="M21 12a9 9 0 1 1-2.64-6.36L21 8"/><polyline points="21 3 21 8 16 8"/>'),
  power: iWrap('<path d="M12 3v8"/><path d="M6.8 6.8a8 8 0 1 0 10.4 0"/>'),
  trash: iWrap('<polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>'),
};

export const weaponIcon = (id) => WEAPON_SVG[id] || WEAPON_SVG.fist;
export const uiIcon = (id) => UI_SVG[id] || '';
