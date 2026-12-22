const STROKE = 'fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"';

function svg(body: string): string {
  return `<svg viewBox="0 0 24 24" aria-hidden="true" ${STROKE}>${body}</svg>`;
}

export const ICONS = {
  menu: svg('<path d="M4 7h16M4 12h16M4 17h16"/>'),
  globe: svg('<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.6 2.6 3.6 5.4 3.6 8.5s-1 5.9-3.6 8.5c-2.6-2.6-3.6-5.4-3.6-8.5s1-5.9 3.6-8.5z"/>'),
  people: svg('<circle cx="9" cy="8" r="3.2"/><path d="M3.5 19.5c.6-3.3 2.8-5.2 5.5-5.2s4.9 1.9 5.5 5.2"/><circle cx="17" cy="9" r="2.4"/><path d="M16.2 14.4c2.3.1 3.9 1.8 4.3 4.6"/>'),
  briefcase: svg('<rect x="3.5" y="7.5" width="17" height="12" rx="2"/><path d="M9 7.5V5.8c0-.7.6-1.3 1.3-1.3h3.4c.7 0 1.3.6 1.3 1.3v1.7M3.5 12.5h17"/>'),
  parking: svg('<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M10 16.5v-9h3a2.6 2.6 0 0 1 0 5.2h-3"/>'),
  smile: svg('<circle cx="12" cy="12" r="8.5"/><path d="M8.5 14.2c.9 1.3 2.1 2 3.5 2s2.6-.7 3.5-2"/><path d="M9.2 9.6h.01M14.8 9.6h.01" stroke-width="2.6"/>'),
  pause: svg('<path d="M9 6v12M15 6v12" stroke-width="2.6"/>'),
  play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/></svg>',
  fast: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6v12l8-6zM12.5 6v12l8-6z" fill="currentColor"/></svg>',
  fastest: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 7v10l6-5zM9 7v10l6-5zM16 7v10l6-5z" fill="currentColor"/></svg>',
  rotate: svg('<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.8 4.2v4.6h-4.6"/>'),
  buildingView: svg('<path d="M4.5 20.5v-11l5-3v14M9.5 20.5V4l6 3v13.5M15.5 20.5V11l4 2v7.5" stroke-dasharray="0"/><path d="M3 20.5h18"/>'),
  undo: svg('<path d="M9 14.5 4.5 10 9 5.5"/><path d="M4.5 10h10a5 5 0 0 1 0 10H11"/>'),
  close: svg('<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>'),
  lock: svg('<rect x="5.5" y="10.5" width="13" height="9.5" rx="2"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>'),
  land: svg('<path d="M2.5 19.5 9 8.5l3.6 5.6 2.4-3.3 6.5 8.7z"/><path d="M7.4 11.2 9 12.3l1.6-1.1"/>'),
  roads: svg('<path d="M8 3.5 5 20.5M16 3.5l3 17"/><path d="M12 4.5v2.5M12 10.8v2.4M12 17v2.5"/>'),
  traffic: svg('<rect x="8" y="2.8" width="8" height="15.4" rx="2.6"/><circle cx="12" cy="6.6" r="1.4"/><circle cx="12" cy="10.5" r="1.4"/><circle cx="12" cy="14.4" r="1.4"/><path d="M12 18.2v3"/>'),
  homes: svg('<rect x="5" y="3.5" width="14" height="17" rx="1"/><path d="M8.5 7.5h2M13.5 7.5h2M8.5 11h2M13.5 11h2M8.5 14.5h2M13.5 14.5h2M10.5 20.5v-2.7h3v2.7"/>'),
  work: svg('<path d="M3.5 20.5V10l5 3V10l5 3V6.5h3v-3h3v17z"/><path d="M3.5 20.5h17"/>'),
  services: svg('<path d="M3.5 9.5 12 4l8.5 5.5"/><path d="M5.5 9.5v9M9.8 9.5v9M14.2 9.5v9M18.5 9.5v9M3.5 20.5h17"/>'),
  fun: svg('<path d="M4 9.5h16l-1.2 3.2a2 2 0 0 0 0 1.6L20 17.5H4l1.2-3.2a2 2 0 0 0 0-1.6z"/><path d="M14.5 9.5v8" stroke-dasharray="1.6 1.8"/>'),
  places: svg('<path d="M12 3.5 6.5 12h3L6 17h12l-3.5-5h3z"/><path d="M12 17v3.5"/>'),
  utilities: svg('<path d="M13 3.5 6 13.5h5l-1 7 7-10h-5z"/>'),
  water: svg('<path d="M12 3.5c3.2 4.2 5.5 7.4 5.5 10.2a5.5 5.5 0 0 1-11 0c0-2.8 2.3-6 5.5-10.2z"/>'),
  save: svg('<path d="M5 4h11l3 3v13H5z"/><path d="M8 4v5h7V4M8 20v-6h8v6"/>'),
  folder: svg('<path d="M3.5 6.5a1.5 1.5 0 0 1 1.5-1.5h4.3l2 2.3H19a1.5 1.5 0 0 1 1.5 1.5v9.7A1.5 1.5 0 0 1 19 20H5a1.5 1.5 0 0 1-1.5-1.5z"/>'),
  home: svg('<path d="M4 11 12 4.5 20 11M6 9.5v10h12v-10"/>'),
  plus: svg('<path d="M12 5v14M5 12h14"/>'),
  report: svg('<path d="M4.5 20.5h15"/><path d="M7 17v-5M12 17V7M17 17v-8"/>'),
  shield: svg('<path d="M12 3.5 5 6.3v5.2c0 4.3 2.9 7.6 7 9 4.1-1.4 7-4.7 7-9V6.3z"/>'),
  edit: svg('<path d="M4.5 19.5h4l10-10-4-4-10 10z"/><path d="M13 7l4 4"/>'),
} as const;

export type IconName = keyof typeof ICONS;

export function icon(name: IconName, className = "icon"): string {
  return `<span class="${className}">${ICONS[name]}</span>`;
}
