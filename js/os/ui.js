// Composants communs de l'OS : icônes Lucide intégrées, fabrique d'éléments, boîtes de dialogue, toasts.

import { garderDefilement, redessinSurPlace } from './hauteur-retenue.js';

// Icônes Lucide (licence ISC, https://lucide.dev), tracés intégrés au code.
export const ICONES = {
  "mic": '<path d="M12 19v3"/> <path d="M19 10v2a7 7 0 0 1-14 0v-2"/> <rect x="9" y="2" width="6" height="13" rx="3"/>',
  "square": '<rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor"/>',
  "ban": '<circle cx="12" cy="12" r="10"/> <path d="m4.9 4.9 14.2 14.2"/>',
  "log-in": '<path d="m10 17 5-5-5-5"/> <path d="M15 12H3"/> <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/>',
  "star": '<path d="M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z"/>',
  "house": '<path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/> <path d="M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  "layout-dashboard": '<rect width="7" height="9" x="3" y="3" rx="1"/> <rect width="7" height="5" x="14" y="3" rx="1"/> <rect width="7" height="9" x="14" y="12" rx="1"/> <rect width="7" height="5" x="3" y="16" rx="1"/>',
  "square-kanban": '<rect width="18" height="18" x="3" y="3" rx="2"/> <path d="M8 7v7"/> <path d="M12 7v4"/> <path d="M16 7v9"/>',
  "book-open": '<path d="M12 7v14"/> <path d="M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z"/>',
  "list": '<path d="M3 5h.01"/> <path d="M3 12h.01"/> <path d="M3 19h.01"/> <path d="M8 5h13"/> <path d="M8 12h13"/> <path d="M8 19h13"/>',
  "settings": '<path d="M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915"/> <circle cx="12" cy="12" r="3"/>',
  "sun": '<circle cx="12" cy="12" r="4"/> <path d="M12 2v2"/> <path d="M12 20v2"/> <path d="m4.93 4.93 1.41 1.41"/> <path d="m17.66 17.66 1.41 1.41"/> <path d="M2 12h2"/> <path d="M20 12h2"/> <path d="m6.34 17.66-1.41 1.41"/> <path d="m19.07 4.93-1.41 1.41"/>',
  "moon": '<path d="M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401"/>',
  "log-out": '<path d="m16 17 5-5-5-5"/> <path d="M21 12H9"/> <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/>',
  "panel-left-open": '<rect width="18" height="18" x="3" y="3" rx="2"/> <path d="M9 3v18"/> <path d="m14 9 3 3-3 3"/>',
  "panel-left-close": '<rect width="18" height="18" x="3" y="3" rx="2"/> <path d="M9 3v18"/> <path d="m16 15-3-3 3-3"/>',
  "menu": '<path d="M4 5h16"/> <path d="M4 12h16"/> <path d="M4 19h16"/>',
  "x": '<path d="M18 6 6 18"/> <path d="m6 6 12 12"/>',
  "paperclip": '<path d="m16 6-8.414 8.586a2 2 0 0 0 2.829 2.829l8.414-8.586a4 4 0 1 0-5.657-5.657l-8.379 8.551a6 6 0 1 0 8.485 8.485l8.379-8.551"/>',
  "pin": '<path d="M12 17v5"/> <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z"/>',
  "plus": '<path d="M5 12h14"/> <path d="M12 5v14"/>',
  "search": '<path d="m21 21-4.34-4.34"/> <circle cx="11" cy="11" r="8"/>',
  "funnel": '<path d="M10 20a1 1 0 0 0 .553.895l2 1A1 1 0 0 0 14 21v-7a2 2 0 0 1 .517-1.341L21.74 4.67A1 1 0 0 0 21 3H3a1 1 0 0 0-.742 1.67l7.225 7.989A2 2 0 0 1 10 14z"/>',
  "printer": '<path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/> <path d="M6 9V3a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v6"/> <rect x="6" y="14" width="12" height="8" rx="1"/>',
  "download":'<path d="M12 15V3"/> <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/> <path d="m7 10 5 5 5-5"/>',
  "mail": '<path d="m22 7-8.991 5.727a2 2 0 0 1-2.009 0L2 7"/> <rect x="2" y="4" width="20" height="16" rx="2"/>',
  "mail-check": '<path d="M22 13V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v12c0 1.1.9 2 2 2h8"/> <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/> <path d="m16 19 2 2 4-4"/>',
  "phone": '<path d="M13.832 16.568a1 1 0 0 0 1.213-.303l.355-.465A2 2 0 0 1 17 15h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2A18 18 0 0 1 2 4a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v3a2 2 0 0 1-.8 1.6l-.468.351a1 1 0 0 0-.292 1.233 14 14 0 0 0 6.392 6.384"/>',
  "globe": '<circle cx="12" cy="12" r="10"/> <path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/> <path d="M2 12h20"/>',
  "calendar": '<path d="M8 2v3"/> <path d="M16 2v3"/> <rect x="3" y="3" width="18" height="18" rx="2"/> <path d="M3 9h18"/>',
  "calendar-check": '<path d="M8 2v3"/> <path d="M16 2v3"/> <rect x="3" y="3" width="18" height="18" rx="2"/> <path d="M3 9h18"/> <path d="m9 15 2 2 4-4"/>',
  "check": '<path d="M20 6 9 17l-5-5"/>',
  "lock": '<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/> <path d="M7 11V7a5 5 0 0 1 10 0v4"/>',
  "circle-help": '<circle cx="12" cy="12" r="10"/> <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/> <path d="M12 17h.01"/>',
  "circle-x": '<circle cx="12" cy="12" r="10"/> <path d="m15 9-6 6"/> <path d="m9 9 6 6"/>',
  "check-check": '<path d="M18 6 7 17l-5-5"/> <path d="m22 10-7.5 7.5L13 16"/>',
  "trash-2": '<path d="M10 11v6"/> <path d="M14 11v6"/> <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/> <path d="M3 6h18"/> <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  "copy": '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/> <path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  "camera": '<path d="M13.997 4a2 2 0 0 1 1.76 1.05l.486.9A2 2 0 0 0 18.003 7H20a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h1.997a2 2 0 0 0 1.759-1.048l.489-.904A2 2 0 0 1 10.004 4z"/> <circle cx="12" cy="13" r="3"/>',
  "file-text": '<path d="M6 22a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h8a2.4 2.4 0 0 1 1.704.706l3.588 3.588A2.4 2.4 0 0 1 20 8v12a2 2 0 0 1-2 2z"/> <path d="M14 2v5a1 1 0 0 0 1 1h5"/> <path d="M10 9H8"/> <path d="M16 13H8"/> <path d="M16 17H8"/>',
  "wrench": '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.106-3.105c.32-.322.863-.22.983.218a6 6 0 0 1-8.259 7.057l-7.91 7.91a1 1 0 0 1-2.999-3l7.91-7.91a6 6 0 0 1 7.057-8.259c.438.12.54.662.219.984z"/>',
  "link": '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/> <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  "chevron-left": '<path d="m15 18-6-6 6-6"/>',
  "chevron-right": '<path d="m9 18 6-6-6-6"/>',
  "chevron-down": '<path d="m6 9 6 6 6-6"/>',
  "arrow-up-down": '<path d="m21 16-4 4-4-4"/> <path d="M17 20V4"/> <path d="m3 8 4-4 4 4"/> <path d="M7 4v16"/>',
  "arrow-up": '<path d="m5 12 7-7 7 7"/> <path d="M12 19V5"/>',
  "arrow-down": '<path d="M12 5v14"/> <path d="m19 12-7 7-7-7"/>',
  "flame": '<path d="M12 3q1 4 4 6.5t3 5.5a1 1 0 0 1-14 0 5 5 0 0 1 1-3 1 1 0 0 0 5 0c0-2-1.5-3-1.5-5q0-2 2.5-4"/>',
  "clock": '<circle cx="12" cy="12" r="10"/> <path d="M12 6v6l4 2"/>',
  "triangle-alert": '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/> <path d="M12 9v4"/> <path d="M12 17h.01"/>',
  "users": '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/> <path d="M16 3.128a4 4 0 0 1 0 7.744"/> <path d="M22 21v-2a4 4 0 0 0-3-3.87"/> <circle cx="9" cy="7" r="4"/>',
  "user": '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/> <circle cx="12" cy="7" r="4"/>',
  "sparkles": '<path d="M11.017 2.814a1 1 0 0 1 1.966 0l1.051 5.558a2 2 0 0 0 1.594 1.594l5.558 1.051a1 1 0 0 1 0 1.966l-5.558 1.051a2 2 0 0 0-1.594 1.594l-1.051 5.558a1 1 0 0 1-1.966 0l-1.051-5.558a2 2 0 0 0-1.594-1.594l-5.558-1.051a1 1 0 0 1 0-1.966l5.558-1.051a2 2 0 0 0 1.594-1.594z"/> <path d="M20 2v4"/> <path d="M22 4h-4"/> <circle cx="4" cy="20" r="2"/>',
  "target": '<circle cx="12" cy="12" r="10"/> <circle cx="12" cy="12" r="6"/> <circle cx="12" cy="12" r="2"/>',
  "eye-off": '<path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49"/> <path d="M14.084 14.158a3 3 0 0 1-4.242-4.242"/> <path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143"/> <path d="m2 2 20 20"/>',
  "eye": '<path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/> <circle cx="12" cy="12" r="3"/>',
  "pencil": '<path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/> <path d="m15 5 4 4"/>',
  "archive": '<rect width="20" height="5" x="2" y="3" rx="1"/> <path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8"/> <path d="M10 12h4"/>',
  "archive-restore": '<rect width="20" height="5" x="2" y="3" rx="1"/> <path d="M4 8v11a2 2 0 0 0 2 2h2"/> <path d="M20 8v11a2 2 0 0 1-2 2h-2"/> <path d="m9 15 3-3 3 3"/> <path d="M12 12v9"/>',
  "rotate-ccw": '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/> <path d="M3 3v5h5"/>',
  "bookmark": '<path d="M17 3a2 2 0 0 1 2 2v15a1 1 0 0 1-1.496.868l-4.512-2.578a2 2 0 0 0-1.984 0l-4.512 2.578A1 1 0 0 1 5 20V5a2 2 0 0 1 2-2z"/>',
  "bookmark-plus": '<path d="M12 7v6"/> <path d="M15 10H9"/> <path d="M17 3a2 2 0 0 1 2 2v15a1 1 0 0 1-1.496.868l-4.512-2.578a2 2 0 0 0-1.984 0l-4.512 2.578A1 1 0 0 1 5 20V5a2 2 0 0 1 2-2z"/>',
  "arrow-right-left": '<path d="m16 3 4 4-4 4"/> <path d="M20 7H4"/> <path d="m8 21-4-4 4-4"/> <path d="M4 17h16"/>',
  "ellipsis": '<circle cx="12" cy="12" r="1"/> <circle cx="19" cy="12" r="1"/> <circle cx="5" cy="12" r="1"/>',
  "history": '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/> <path d="M3 3v5h5"/> <path d="M12 7v5l4 2"/>',
  "sticky-note": '<path d="M21 9a2.4 2.4 0 0 0-.706-1.706l-3.588-3.588A2.4 2.4 0 0 0 15 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2z"/> <path d="M15 3v5a1 1 0 0 0 1 1h5"/>',
  "briefcase": '<path d="M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/> <rect width="20" height="14" x="2" y="6" rx="2"/>',
  "refresh-cw": '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/> <path d="M21 3v5h-5"/> <path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/> <path d="M8 16H3v5"/>',
  "wifi-off": '<path d="M12 20h.01"/> <path d="M8.5 16.429a5 5 0 0 1 7 0"/> <path d="M5 12.859a10 10 0 0 1 5.17-2.69"/> <path d="M19 12.859a10 10 0 0 0-2.007-1.523"/> <path d="M2 8.82a15 15 0 0 1 4.177-2.643"/> <path d="M22 8.82a15 15 0 0 0-11.288-3.764"/> <path d="m2 2 20 20"/>',
  "trophy": '<path d="M10 14.66V17a1 1 0 0 1-1 1 2 2 0 0 0-2 2v2"/> <path d="M14 14.66V17a1 1 0 0 0 1 1 2 2 0 0 1 2 2v2"/> <path d="M17.916 10H19.5A2.5 2.5 0 0 0 22 7.5V5a1 1 0 0 0-1-1h-3"/> <path d="M4 22h16"/> <path d="M6 9a6 6 0 0 0 12 0V3a1 1 0 0 0-1-1H7a1 1 0 0 0-1 1z"/> <path d="M6.084 10H4.5A2.5 2.5 0 0 1 2 7.5V5a1 1 0 0 1 1-1h3"/>',
  "euro": '<path d="M4 10h12"/> <path d="M4 14h9"/> <path d="M19 6a7.7 7.7 0 0 0-5.2-2A7.9 7.9 0 0 0 6 12c0 4.4 3.5 8 7.8 8 2 0 3.8-.8 5.2-2"/>',
  "chart-column": '<path d="M3 3v16a2 2 0 0 0 2 2h16"/> <path d="M18 17V9"/> <path d="M13 17V5"/> <path d="M8 17v-3"/>',
  "maximize": '<path d="M8 3H5a2 2 0 0 0-2 2v3"/> <path d="M21 8V5a2 2 0 0 0-2-2h-3"/> <path d="M3 16v3a2 2 0 0 0 2 2h3"/> <path d="M16 21h3a2 2 0 0 0 2-2v-3"/>',
  "minimize": '<path d="M8 3v3a2 2 0 0 1-2 2H3"/> <path d="M21 8h-3a2 2 0 0 1-2-2V3"/> <path d="M3 16h3a2 2 0 0 1 2 2v3"/> <path d="M16 21v-3a2 2 0 0 1 2-2h3"/>',
  "shield-check": '<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/> <path d="m9 12 2 2 4-4"/>',
  "external-link": '<path d="M15 3h6v6"/> <path d="M10 14 21 3"/> <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  "circle-check": '<circle cx="12" cy="12" r="10"/> <path d="m16 9-5.5 5.5L8 12"/>',
  "undo-2": '<path d="M9 14 4 9l5-5"/> <path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11"/>',
  "minus": '<path d="M5 12h14"/>',
  "building-2": '<path d="M6 22V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v18Z"/> <path d="M6 12H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2"/> <path d="M18 9h2a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2"/> <path d="M10 6h4"/> <path d="M10 10h4"/> <path d="M10 14h4"/> <path d="M10 18h4"/>',
  "tag": '<path d="M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z"/> <circle cx="7.5" cy="7.5" r=".5" fill="currentColor"/>',
  "map-pin": '<path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0"/> <circle cx="12" cy="10" r="3"/>',
  "user-plus": '<path d="M2 21a8 8 0 0 1 10.434-7.62"/> <circle cx="10" cy="8" r="5"/> <path d="M19 16v6"/> <path d="M22 19h-6"/>',
  "chevron-up": '<path d="m18 15-6-6-6 6"/>',
  "columns-3": '<rect width="18" height="18" x="3" y="3" rx="2"/> <path d="M9 3v18"/> <path d="M15 3v18"/>',
  "flag": '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/> <line x1="4" x2="4" y1="22" y2="15"/>',
  "handshake": '<path d="m11 17 2 2a1 1 0 1 0 3-3"/> <path d="m14 14 2.5 2.5a1 1 0 1 0 3-3l-3.88-3.88a3 3 0 0 0-4.24 0l-.88.88a1 1 0 1 1-3-3l2.81-2.81a5.79 5.79 0 0 1 7.06-.87l.47.28a2 2 0 0 0 1.42.25L21 4"/> <path d="m21 3 1 11h-2"/> <path d="M3 3 2 14l6.5 6.5a1 1 0 1 0 3-3"/> <path d="M3 4h8"/>',
  "circle": '<circle cx="12" cy="12" r="10"/>',
  "circle-alert": '<circle cx="12" cy="12" r="10"/> <line x1="12" x2="12" y1="8" y2="12"/> <line x1="12" x2="12.01" y1="16" y2="16"/>',
  "info": '<circle cx="12" cy="12" r="10"/> <path d="M12 16v-4"/> <path d="M12 8h.01"/>',
  "folder-plus": '<path d="M12 10v6"/> <path d="M9 13h6"/> <path d="M20 20a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z"/>',
  "folder-kanban": '<path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.93a2 2 0 0 1-1.66-.9l-.82-1.2A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13c0 1.1.9 2 2 2Z"/> <path d="M8 10v4"/> <path d="M12 10v2"/> <path d="M16 10v6"/>',
  "activity": '<path d="M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2"/>',
  "upload": '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/> <polyline points="17 8 12 3 7 8"/> <line x1="12" x2="12" y1="3" y2="15"/>',
  "image": '<rect width="18" height="18" x="3" y="3" rx="2" ry="2"/> <circle cx="9" cy="9" r="2"/> <path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/>',
  "file-archive": '<path d="M10 12v-1"/> <path d="M10 18v-2"/> <path d="M10 7V6"/> <path d="M14 2v4a2 2 0 0 0 2 2h4"/> <path d="M15.5 22H18a2 2 0 0 0 2-2V7l-5-5H6a2 2 0 0 0-2 2v16a2 2 0 0 0 .274 1.01"/> <circle cx="10" cy="20" r="2"/>',
  "inbox":'<polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/> <path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
  "git-branch": '<line x1="6" x2="6" y1="3" y2="15"/> <circle cx="18" cy="6" r="3"/> <circle cx="6" cy="18" r="3"/> <path d="M18 9a9 9 0 0 1-9 9"/>',
  "flask-conical": '<path d="M10 2v7.527a2 2 0 0 1-.211.896L4.72 20.55a1 1 0 0 0 .9 1.45h12.76a1 1 0 0 0 .9-1.45l-5.069-10.127A2 2 0 0 1 14 9.527V2"/> <path d="M8.5 2h7"/> <path d="M7 16h10"/>',
};
const SVG_NS = 'http://www.w3.org/2000/svg';

/** Icône Lucide en SVG (élément DOM). */
export function icone(nom, { taille = 18, classe = '' } = {}) {
  const tpl = document.createElement('template');
  tpl.innerHTML = `<svg xmlns="${SVG_NS}" width="${taille}" height="${taille}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false" class="icone ${classe}">${ICONES[nom] || ''}</svg>`;
  return tpl.content.firstElementChild;
}

/**
 * Fabrique d'éléments : h('button', { class: 'bouton', onclick }, 'Texte', enfant...).
 * Les chaînes deviennent des nœuds texte (jamais d'HTML injecté).
 */
export function h(tag, attrs = {}, ...enfants) {
  const el = document.createElement(tag);
  for (const [cle, valeur] of Object.entries(attrs || {})) {
    if (cle === 'exclusifs') { if (valeur) el.dataset.exclusifs = String(valeur); continue; }   // AM2 : nom d'un groupe de boutons qui s'excluent (« Accepter » / « Rejeter ») : l'un occupé grise les autres
    if (cle === 'occupe' || cle === 'delaiOccupe') continue;   // AM2 : `occupe: false` = sortie de secours ; `delaiOccupe` = durée max d'une action longue (ms) ; jamais écrits dans le DOM
    if (valeur === null || valeur === undefined || valeur === false) continue;
    if (cle === 'onclick' && tag === 'button' && typeof valeur === 'function') {
      if (attrs['aria-haspopup'] === 'dialog') el.addEventListener('click', () => noterOuvreur(el));   // avant le gestionnaire : la fenêtre s'ouvre dedans
      el.addEventListener('click', enveloppeOccupe(el, valeur, attrs?.occupe === false, Number(attrs?.delaiOccupe) > 0 ? Number(attrs.delaiOccupe) : DELAI_OCCUPE_DEFAUT_MS));
    } else if (cle.startsWith('on') && typeof valeur === 'function') {
      el.addEventListener(cle.slice(2).toLowerCase(), valeur);
    } else if (cle === 'class') {
      el.className = valeur;
    } else if (cle === 'style' && typeof valeur === 'object') {
      for (const [prop, v] of Object.entries(valeur)) {
        if (prop.startsWith('--')) el.style.setProperty(prop, v);
        else el.style[prop] = v;
      }
    } else if (cle === 'value') {
      el.value = valeur;
    } else if (cle === 'dataset') {
      Object.assign(el.dataset, valeur);
    } else if (cle in el && typeof valeur !== 'string' && cle !== 'list') {
      el[cle] = valeur;
    } else if (valeur === true) {
      el.setAttribute(cle, '');
    } else {
      el.setAttribute(cle, valeur);
    }
  }
  ajouter(el, enfants);
  // Pilotabilité : un bouton qui annonce qu'il ouvre quelque chose dit dès le premier affichage qu'il est fermé.
  if (tag === 'button' && attrs?.['aria-haspopup'] && !el.getAttribute('aria-expanded')) el.setAttribute('aria-expanded', 'false');
  return el;
}

// Le bouton (aria-haspopup="dialog") qui vient d'être cliqué : dialogue() le dit ouvert tant que sa fenêtre l'est. Oublié juste après le clic s'il n'ouvre rien.
let ouvreurDeFenetre = null;
function noterOuvreur(el) {
  ouvreurDeFenetre = el;
  setTimeout(() => { if (ouvreurDeFenetre === el) ouvreurDeFenetre = null; }, 0);
}

// ---------------------------------------------------------------- bouton occupé (AM2, 18/12/2026, docs/consignes-ui.md « Bouton occupé »)
// Règle globale : un bouton fabriqué par h() dont le gestionnaire de clic RENVOIE UNE PROMESSE est « occupé » (aria-busy, disabled, data-etat="occupe", voisins grisés)
// tant qu'elle n'est pas réglée. L'apparence (gris plein, rond) est dans css/os.css ; le texte du bouton ne change jamais.
export const DELAI_OCCUPE_DEFAUT_MS = 30000;   // sans réponse au bout de 30 s : bouton libéré + « ⚠ Pas de réponse. Réessaie. » (une action longue déclare sa durée : `delaiOccupe`)
export const TEXTE_SANS_REPONSE = 'Pas de réponse. Réessaie.';
export const DUREE_REUSSITE_MS = 5000;   // la réussite reste ~5 s ; l'échec reste jusqu'à fermeture
let zoneEtatOccupe = null;
let zoneErreurOccupe = null;
const boutonsOccupes = new Map();   // bouton -> { phrase (lue par l'assistant), aParle (un toast a été émis pendant l'attente), minuteur, restes (styles posés) }
const gardaitLeFocus = new WeakSet();

function nomDuBouton(el) {
  const nom = (el.getAttribute('aria-label') || el.textContent || '').replace(/\s+/g, ' ').trim();
  return nom || 'Action';
}

function zone(role, classeRole, vivant) {
  const z = h('div', { class: 'sr-only', role, 'aria-live': vivant, dataset: { role: classeRole } });
  document.body.append(z);
  return z;
}

/** Zones invisibles (sr-only), uniques pour toute la page : l'assistant y lit « <nom> : en cours… » (role="status"), ou l'erreur d'une promesse jamais réglée (role="alert"). */
function annoncerOccupe(erreur = null) {
  if (!zoneEtatOccupe || !zoneEtatOccupe.parentNode) zoneEtatOccupe = zone('status', 'etat-occupe', 'polite');
  const phrases = [...boutonsOccupes.values()].map((e) => e.phrase);
  zoneEtatOccupe.textContent = phrases.length ? phrases[phrases.length - 1] : '';
  if (erreur) {
    if (!zoneErreurOccupe || !zoneErreurOccupe.parentNode) zoneErreurOccupe = zone('alert', 'erreur-occupe', 'assertive');
    zoneErreurOccupe.textContent = erreur;
  }
}

/**
 * UN SEUL endroit pour dire le résultat d'une action de bouton (AM2, à confirmer par Jérôme : aujourd'hui le toast du bas de page, celui du bouton « Annuler »).
 * Réussite : ~5 s. Échec : reste jusqu'à fermeture (bouton « Fermer »). Le symbole (✓ ou ⚠) est celui de l'icône du toast (jamais écrit une seconde fois dans le texte) ; la couleur n'est jamais seule.
 * Changer d'endroit (sous le bouton, dans la fiche…) = ne modifier que cette fonction.
 */
export function annoncerResultat(bouton, ok, texte) {
  if (!texte) return;
  if (ok) toast(texte, { duree: DUREE_REUSSITE_MS, sansEcho: true });
  else toast(texte, { type: 'erreur', duree: 0, action: { libelle: 'Fermer', surClic: () => {} }, sansEcho: true });
}

/** Un toast est émis pendant qu'un bouton est occupé : l'écran a déjà dit le résultat, pas de doublon (appelé par toast()). */
function noterToast() {
  for (const e of boutonsOccupes.values()) e.aParle = true;
  for (const a of attentes.values()) a.aParle = true;
}

const messageDErreur = (e) => (typeof e?.message === 'string' && e.message ? e.message : 'Impossible de terminer. Réessaie.');

/** Le bouton garde EXACTEMENT sa taille et sa position (un outil qui capture l'écran puis clique aux coordonnées ne doit rien voir bouger). */
function figerTaille(el, restes) {
  if (typeof el.getBoundingClientRect !== 'function') return;
  const r = el.getBoundingClientRect();
  if (!r.width) return;
  for (const [k, v] of [['width', `${r.width}px`], ['minWidth', `${r.width}px`], ['height', `${r.height}px`], ['minHeight', `${r.height}px`]]) { restes[k] = el.style[k]; el.style[k] = v; }
  const ic = el.firstElementChild;
  const sansIcone = !(ic?.tagName?.toLowerCase() === 'svg');
  if (sansIcone && (r.width < 36 || r.height <= 26)) {   // petit bouton sans icône (zoom « − », « 100 % », « + ») : rond de 10 px collé à gauche, pastille fine, pour ne masquer qu'un caractère au plus
    for (const [k, v] of [['--rond-taille', '10px'], ['--rond-x', '2px'], ['--rond-pastille', '1px']]) { restes[k] = el.style.getPropertyValue(k); el.style.setProperty(k, v); }
  }   // icône de tête : le rond prend SA place (même position, même taille) ; sans icône, la CSS pose le rond à gauche par-dessus le libellé
  if (ic?.tagName?.toLowerCase() === 'svg' && typeof ic.getBoundingClientRect === 'function') {
    const ri = ic.getBoundingClientRect();
    if (ri.width) for (const [k, v] of [['--rond-x', `${ri.left - r.left - (el.clientLeft || 0)}px`], ['--rond-taille', `${ri.width}px`]]) { restes[k] = el.style.getPropertyValue(k); el.style.setProperty(k, v); }
  }
  if (getComputedStyle(el).position === 'static') { restes.position = el.style.position; el.style.position = 'relative'; }   // le rond d'un bouton sans icône se pose en position absolue
}
function rendreTaille(el, restes) {
  for (const [k, v] of Object.entries(restes)) { if (k.startsWith('--')) { if (v) el.style.setProperty(k, v); else el.style.removeProperty(k); } else el.style[k] = v; }
}

/** Écran qui REDESSINE ses boutons pendant une écriture (le bouton cliqué n'est plus dans la page) : le nouveau bouton prend l'état occupé, à la même taille. */
export function signalerBoutonOccupe(el) {
  if (!el) return;
  figerTaille(el, {});
  el.disabled = true;
  el.setAttribute('aria-busy', 'true');
  el.dataset.etat = 'occupe';
}

function marquerOccupe(el, delai) {
  if (el.dataset.etat === 'occupe') return false;
  const etat = { phrase: `${nomDuBouton(el)} : en cours…`, aParle: false, restes: {}, minuteur: null };
  figerTaille(el, etat.restes);   // mesuré AVANT de griser quoi que ce soit
  el.dataset.avantDisabled = el.disabled ? '1' : '0';   // un gestionnaire écran peut avoir grisé le bouton lui-même, avant de renvoyer sa promesse
  if (document.activeElement === el) gardaitLeFocus.add(el);   // `disabled` fait perdre le focus : rendu à la libération
  el.disabled = true;
  el.setAttribute('aria-busy', 'true');
  el.dataset.etat = 'occupe';
  for (const v of Array.from(el.parentNode?.children || [])) {
    // Seuls les boutons déclarés EXCLUSIFS (même `exclusifs`) sont grisés ; les autres restent cliquables (plusieurs actions presque en même temps). Seul `disabled` change : même taille, même place.
    if (el.dataset.exclusifs && v !== el && v.tagName === 'BUTTON' && v.dataset?.exclusifs === el.dataset.exclusifs && !v.disabled) { v.disabled = true; v.dataset.occupeVoisin = '1'; }
  }
  boutonsOccupes.set(el, etat);
  annoncerOccupe();
  etat.minuteur = setTimeout(() => { if (el.dataset.etat === 'occupe') retirerOccupe(el, { sansReponse: true }); }, delai);
  etat.minuteur.unref?.();
  return true;
}

/** `fin` : { ok } ou { erreur } (la promesse est réglée) ou { sansReponse } (délai dépassé) ; rien (une fenêtre s'est ouverte) = pas de message. */
function retirerOccupe(el, fin = null) {
  const etat = boutonsOccupes.get(el);
  boutonsOccupes.delete(el);
  if (etat) { clearTimeout(etat.minuteur); rendreTaille(el, etat.restes); }
  if (el.dataset.etat === 'occupe') {
    el.removeAttribute('aria-busy');
    if (el.dataset.avantDisabled !== '1') el.disabled = false;
    el.dataset.etat = 'repos';
    delete el.dataset.avantDisabled;
    for (const v of Array.from(el.parentNode?.children || [])) {
      if (v.dataset?.occupeVoisin === '1') { v.disabled = false; delete v.dataset.occupeVoisin; }
    }
    if (gardaitLeFocus.has(el) && el.isConnected && !el.disabled) el.focus?.();
    gardaitLeFocus.delete(el);
  }
  annoncerOccupe(fin?.sansReponse ? `${nomDuBouton(el)} : ${TEXTE_SANS_REPONSE}` : null);
  if (!fin || !etat) return;
  if (fin.sansReponse) annoncerResultat(el, false, TEXTE_SANS_REPONSE);
  else if (fin.erreur !== undefined && !etat.aParle) annoncerResultat(el, false, messageDErreur(fin.erreur));   // rejet sans message d'écran : jamais un échec muet
}

// Fenêtres ouvertes PENDANT le clic (avant que le gestionnaire ait rendu sa promesse) : le bouton n'est pas marqué « occupé » tant qu'elles sont là.
let clicEnCours = null;   // le temps de l'appel du gestionnaire
const attentes = new Map();   // bouton -> { voiles, ouvertes, fermeture, aParle, reprendre } : un second clic est ignoré tant qu'une fenêtre est là ou se referme

/** Rattache une fenêtre au clic qui l'ouvre (ou à celui dont la fenêtre précédente vient de se refermer). Rend la fonction à appeler à sa fermeture. */
function suivreFenetre(voile) {
  const suivis = clicEnCours ? [clicEnCours] : [...attentes.values()].filter((a) => a.fermeture);
  for (const a of suivis) { a.voiles.push(voile); a.ouvertes += 1; a.fermeture = false; }
  return () => {
    for (const a of suivis.splice(0)) {
      a.ouvertes -= 1;
      if (!a.ouvertes) { a.fermeture = true; setTimeout(a.reprendre, 0); }   // le temps qu'une fenêtre suivante s'ouvre
    }
  };
}

/** Une fenêtre s'ouvre : c'est elle qui travaille, plus le bouton qui l'a ouverte (un bouton ne reste pas gris pendant qu'on remplit une fenêtre). Appelée par dialogue(). */
export function relacherLesBoutonsOccupes() {
  for (const el of [...boutonsOccupes.keys()]) retirerOccupe(el);
}

function enveloppeOccupe(el, gestionnaire, sansOccupe, delai) {
  return function (evenement) {
    const enAttente = attentes.get(el);
    if (!sansOccupe && (el.dataset.etat === 'occupe' || enAttente?.fermeture || enAttente?.voiles.some((v) => v.isConnected))) return undefined;   // un clic pendant l'attente ne rappelle pas le gestionnaire
    const avant = clicEnCours;
    const attente = { voiles: [], ouvertes: 0, fermeture: false, aParle: false, reprendre: null };
    clicEnCours = attente;
    let r;
    try { r = gestionnaire.call(this, evenement); } finally { clicEnCours = avant; }
    if (sansOccupe || !r || typeof r.then !== 'function') return r;
    let reglee = false;
    let marque = false;
    const fin = () => { reglee = true; if (attentes.get(el) === attente) attentes.delete(el); };
    // La copie renvoie le rejet (`throw`) : il reste un rejet non géré, comme avant.
    const suivre = () => Promise.resolve(r).then(() => { fin(); if (marque) retirerOccupe(el, { ok: true }); }, (e) => {
      fin();
      if (marque) { retirerOccupe(el, { erreur: e }); throw e; }
      if (!attente.aParle) annoncerResultat(el, false, messageDErreur(e));   // rejet fenêtre ouverte ou à peine refermée : jamais un échec muet
      throw e;
    });
    if (!attente.voiles.length) {
      marque = marquerOccupe(el, delai);
      if (marque) suivre();
      return r;
    }
    // Une fenêtre attend l'utilisateur : bouton au repos ; la dernière refermée, si l'action continue (écriture), il devient occupé.
    attentes.set(el, attente);
    attente.reprendre = () => {
      if (attente.ouvertes || !attente.fermeture) return;   // une autre fenêtre a pris la suite, ou déjà repris
      attente.fermeture = false;
      if (attentes.get(el) === attente) attentes.delete(el);
      if (!reglee) marque = marquerOccupe(el, delai);
    };
    suivre();
    return r;
  };
}

const noeuds = (enfants) => enfants.flat(Infinity).filter((e) => e !== null && e !== undefined && e !== false).map((e) => (e instanceof Node ? e : document.createTextNode(String(e))));
function ajouter(el, enfants) {
  el.append(...noeuds(enfants));
}

/** Vide un élément puis y ajoute des enfants (les valeurs nulles sont ignorées). La page ne remonte pas (js/os/hauteur-retenue.js). */
export function remplir(el, ...enfants) {
  return redessinSurPlace(el, enfants) ? garderDefilement(el, () => redessiner(el, enfants)) : redessiner(el, enfants);
}
function redessiner(el, enfants) {
  const defilements = lireDefilements(el);
  // D'un seul coup : retirés un par un, les morceaux du haut font reculer la page de leur hauteur (le navigateur recale le défilement sur ce qui reste).
  el.replaceChildren(...noeuds(enfants));
  if (defilements.length) rendreDefilements(el, defilements);
  return el;
}

// Un tableau redessiné garde son défilement (tri, filtre, relecture : l'ascenseur ne revient ni à gauche ni en haut).
// Seulement si les colonnes sont les mêmes (même en-tête) : un autre tableau repart à gauche, comme avant.
const BOITES_TABLEAU = '.zone-tableau, .ta-defile';
const signature = (boite) => Array.from(boite.querySelectorAll('thead th'), (th) => th.dataset?.colonne ?? th.textContent.trim()).join('|');
function lireDefilements(el) {
  if (typeof el.querySelectorAll !== 'function') return [];
  return Array.from(el.querySelectorAll(BOITES_TABLEAU)).map((b) => ({ gauche: b.scrollLeft, haut: b.scrollTop, signature: signature(b) })).filter((d) => (d.gauche > 0 || d.haut > 0) && d.signature);
}
function rendreDefilements(el, defilements) {
  const appliquer = () => {
    const boites = Array.from(el.querySelectorAll(BOITES_TABLEAU));
    for (const d of defilements) {
      const boite = boites.find((b) => signature(b) === d.signature);
      if (boite && boite.scrollLeft !== d.gauche) boite.scrollLeft = d.gauche;
      if (boite && boite.scrollTop !== d.haut) boite.scrollTop = d.haut;
    }
  };
  appliquer();
  // l'ajustement des tableaux (largeurs, mode serré) a lieu après le dessin : on rétablit une fois de plus après lui.
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => requestAnimationFrame(appliquer));
}

export function vider(el) {
  while (el.firstChild) el.firstChild.remove();
  return el;
}

// ---------------------------------------------------------------- fin de session

// Les fenêtres sont posées sur <body>, hors de l'écran : redessiner la page de connexion ne les retire pas. Chacune donne ici de quoi la fermer.
const aFermerAvecLaSession = new Set();

/** `fermer` sera appelé si la session se ferme pendant que la fenêtre est là. Rend la fonction qui l'oublie (fenêtre refermée autrement). */
export function fermerAvecLaSession(fermer) {
  aFermerAvecLaSession.add(fermer);
  return () => aFermerAvecLaSession.delete(fermer);
}

/** Session fermée (ici ou dans un autre onglet) : fenêtres, menus et messages se ferment. Une fenêtre qui attend une réponse reçoit « abandon ». */
export function fermerFenetresDeSession() {
  relacherLesBoutonsOccupes();
  for (const fermer of [...aFermerAvecLaSession].reverse()) fermer(); // la dernière ouverte d'abord
  detacherMenu?.();
  document.querySelectorAll('#toasts > .toast').forEach((t) => t.remove());
  if (zoneErreurOccupe) zoneErreurOccupe.textContent = '';
}

// ---------------------------------------------------------------- toasts

/** lien : { libelle, href } ajoute un lien cliquable dans le message (ex. "Ouvrir la fiche"). */
export function toast(message, { type = 'info', duree = 3200, lien = null, action = null, sansEcho = false } = {}) {
  let zone = document.getElementById('toasts');
  if (!zone) {
    zone = h('div', { id: 'toasts', class: 'toasts', role: 'status', 'aria-live': 'polite' });
    document.body.append(zone);
  }
  // Anti-empilement : un message au texte identique remplace le précédent ; au plus 2 messages visibles (le plus ancien part).
  // Jamais retirés par un autre message : les erreurs et les messages avec « Annuler » (l'utilisateur perdrait sa voie de retour).
  const vivants = () => [...zone.querySelectorAll('.toast:not(.sortie)')];
  const protege = (el) => el.classList.contains('toast-erreur') || !!el.querySelector('[data-action="toast-action"]');
  const texte = (el) => el.querySelector('span')?.textContent;
  // Deux « Annuler » au même texte (« Retiré » deux fois) défont deux gestes différents : aucun ne remplace l'autre.
  const porteUnRetour = (el) => el.querySelector('[data-action="toast-action"]')?.textContent === 'Annuler';
  vivants().filter((el) => !porteUnRetour(el) && texte(el) === message && el.classList.contains('toast-erreur') === (type === 'erreur') && !el.querySelector('[data-action="toast-action"]') === !action).forEach((el) => el.remove());
  while (vivants().length >= 2) { const ancien = vivants().find((el) => !protege(el)); if (!ancien) break; ancien.remove(); }
  const t = h('div', { class: `toast toast-${type}${lien ? ' avec-lien' : ''}` }, icone(type === 'erreur' ? 'triangle-alert' : 'circle-check', { taille: 16 }), h('span', {}, message),
    lien ? h('a', { class: 'toast-lien', href: lien.href }, lien.libelle) : null,
    // Action (ex. « Annuler » après un retrait) : un bouton dans le message, qui le ferme.
    action ? h('button', { type: 'button', class: 'toast-action', dataset: { action: 'toast-action' }, onclick: () => { if (joue) return; joue = true; fermer(); action.surClic(); } }, action.libelle) : null); // l'action part UNE fois : un double clic ne la rejoue pas, et un clic pendant le fondu de sortie (250 ms) compte encore
  zone.append(t);
  if (!sansEcho) noterToast();   // AM2 : l'écran a dit le résultat lui-même, pas de doublon automatique
  let joue = false; // l'action du message a déjà été lancée (drapeau à part de `ferme` : la sortie du message ne doit pas avaler un clic)
  let ferme = false;
  function fermer() {
    if (ferme) return;
    ferme = true;
    t.classList.add('sortie');
    setTimeout(() => t.remove(), 250);
  }
  if (duree > 0) setTimeout(fermer, duree);   // duree 0 : reste jusqu'à fermeture (échec d'un bouton)
}

// ---------------------------------------------------------------- boîtes de dialogue

/** « Tab » au bord d'une fenêtre : on repart de l'autre bout. Un menu ouvert par-dessus (rendu hors de la fenêtre) gère ses touches lui-même. */
function garderLeFocus(e, boite) {
  const actif = document.activeElement;
  if (e.defaultPrevented || (actif && actif !== document.body && !boite.contains(actif))) return;
  const arrets = [...boite.querySelectorAll('a[href], button, input, select, textarea, summary, iframe, [tabindex], [contenteditable="true"]')]
    .filter((el) => !el.disabled && el.tabIndex >= 0 && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden');
  if (!arrets.length) return;
  const bord = e.shiftKey ? arrets[0] : arrets.at(-1);
  if (actif === bord || !boite.contains(actif)) {
    e.preventDefault();
    (e.shiftKey ? arrets.at(-1) : arrets[0]).focus();
  }
}

/**
 * Boîte de dialogue modale.
 * boutons : [{ libelle, valeur, style: 'principal' | 'danger' | 'discret', desactive, avantFermeture }]
 * Renvoie une promesse résolue avec la valeur du bouton (null si fermée).
 * peutFermer : (facultatif) fonction qui rend false pour REFUSER la fermeture par la croix, Échap ou le clic sur le voile (travail en cours) ; les boutons ne sont pas concernés.
 * Tant que l'`avantFermeture` d'un bouton travaille, la croix, Échap et le voile ne ferment rien, sans que l'appelant ait à le demander : sinon l'écran croit à un abandon
 * alors que l'écriture a lieu. Un appelant qui écrit SANS passer par le bouton (« Entrée ») doit, lui, le dire avec `peutFermer`.
 */
export function dialogue({ titre, contenu, boutons = [{ libelle: 'OK', valeur: true, style: 'principal' }], classe = '', auMontage, peutFermer } = {}) {
  return new Promise((resoudre) => {
    relacherLesBoutonsOccupes();   // AM2 : le bouton qui a ouvert la fenêtre ne reste pas « occupé » pendant qu'elle est ouverte
    const precedent = document.activeElement;
    const ouvreur = ouvreurDeFenetre;
    ouvreurDeFenetre = null;
    ouvreur?.setAttribute('aria-expanded', 'true');
    const voile = h('div', { class: 'voile-dialogue' });
    const fenetreRefermee = suivreFenetre(voile);
    const idTitre = `dlg-${Math.random().toString(36).slice(2, 8)}`;
    const pied = h('div', { class: 'dialogue-pied' });
    const boite = h('div', { class: `dialogue ${classe}`, role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': idTitre },
      h('div', { class: 'dialogue-tete' },
        h('h2', { id: idTitre }, titre || ''),
        h('button', { class: 'bouton-icone', type: 'button', 'aria-label': 'Fermer', onclick: () => abandonner() }, icone('x'))),
      h('div', { class: 'dialogue-corps' }, contenu || ''),
      pied);
    let boutonsAuTravail = 0;
    const elementsBoutons = boutons.map((b) => {
      const btn = h('button', {
        type: 'button',
        class: `bouton ${b.style === 'principal' ? 'bouton-principal' : b.style === 'danger' ? 'bouton-danger' : 'bouton-secondaire'}`,
        disabled: !!b.desactive,
        dataset: { valeur: String(b.valeur) },
        onclick: async () => {
          if (b.avantFermeture) {
            let ok;
            boutonsAuTravail += 1;
            try { ok = await b.avantFermeture(); } finally { boutonsAuTravail -= 1; }
            if (ok === false) return;
          }
          fermer(typeof b.valeur === 'function' ? b.valeur() : b.valeur, true);
        },
      }, b.libelle);
      pied.append(btn);
      return btn;
    });
    voile.append(boite);
    document.body.append(voile);
    // Échap ferme la fenêtre du dessus, où que soit le focus (un champ intelligent qui ferme sa liste garde l'événement).
    // « Tab » reste dans la fenêtre du dessus au lieu de partir sur la page derrière.
    function surTouche(e) {
      if ((e.key !== 'Escape' && e.key !== 'Tab') || voile !== [...document.querySelectorAll('.voile-dialogue')].at(-1)) return;
      if (e.key === 'Tab') { garderLeFocus(e, boite); return; }
      e.stopPropagation();
      abandonner();
    }
    document.addEventListener('keydown', surTouche);
    // « Entrée » qui vient de fermer la fenêtre : sans preventDefault, la même frappe activait le bouton qui retrouve le focus, et la fenêtre (ou son menu) se rouvrait.
    boite.addEventListener('keydown', (e) => { if (e.key === 'Enter' && ferme) e.preventDefault(); });
    voile.addEventListener('mousedown', (e) => { if (e.target === voile) abandonner(); });
    // Croix, Échap, clic à côté. Le `fermer` rendu à `auMontage` (l'appelant sait ce qu'il fait) n'est pas retenu.
    function abandonner() { if (!boutonsAuTravail) fermer(null); }
    let ferme = false;
    function fermer(valeur, force = false) {
      if (ferme) return;
      if (!force && peutFermer?.() === false) return;
      ferme = true;
      oublierFenetre();
      document.removeEventListener('keydown', surTouche);
      voile.remove();
      ouvreur?.setAttribute('aria-expanded', 'false');
      if (precedent && precedent.isConnected) precedent.focus?.();
      fenetreRefermee();
      resoudre(valeur);
    }
    const oublierFenetre = fermerAvecLaSession(() => fermer(null, true)); // même si `peutFermer` refuse : la session n'existe plus
    auMontage?.({ boite, boutons: elementsBoutons, fermer });
    requestAnimationFrame(() => {
      const cible = boite.querySelector('[autofocus], input, select, textarea') || elementsBoutons.at(-1);
      // Si l'utilisateur est déjà dans un champ de la fenêtre (il a commencé à taper), on ne lui reprend pas le focus.
      if (!boite.contains(document.activeElement)) cible?.focus();
    });
  });
}

export async function confirmer(titre, message, { libelleOk = 'Confirmer', danger = false } = {}) {
  const r = await dialogue({
    titre,
    contenu: h('p', {}, message),
    boutons: [
      { libelle: 'Annuler', valeur: false },
      { libelle: libelleOk, valeur: true, style: danger ? 'danger' : 'principal' },
    ],
  });
  return r === true;
}

/**
 * Bouton d'enregistrement d'un formulaire d'ajout : grisé (style secondaire, `disabled`) tant que le champ ne contient aucun
 * caractère visible, jaune (`bouton-principal`) et cliquable dès la première lettre. Suit le champ à chaque frappe.
 * Renvoie `maj()` : à rappeler après un vidage ou un remplissage du champ par programme (la valeur posée par le code
 * ne déclenche pas d'événement `input`).
 */
export function boutonSelonTexte(bouton, champ) {
  const maj = () => {
    const plein = /\S/.test(String(champ.value ?? ''));
    bouton.disabled = !plein;
    bouton.classList.toggle('bouton-principal', plein);
    bouton.classList.toggle('bouton-secondaire', !plein);
  };
  champ.addEventListener('input', maj);
  maj();
  return maj;
}

/**
 * Demande un texte (ex. nom d'un filtre). Renvoie la chaîne ou null.
 * `enregistrer(texte)` (facultatif) : appelé avant la fermeture ; s'il rend false (refus), la fenêtre reste ouverte avec la saisie.
 */
export async function demanderTexte(titre, { libelle = '', valeur = '', libelleOk = 'Enregistrer', enregistrer } = {}) {
  const champ = h('input', { type: 'text', class: 'champ', value: valeur, 'aria-label': libelle || titre, autofocus: true });
  const r = await dialogue({
    titre,
    contenu: h('label', { class: 'bloc-champ' }, h('span', { class: 'etiquette' }, libelle), champ),
    boutons: [
      { libelle: 'Annuler', valeur: null },
      { libelle: libelleOk, valeur: () => champ.value.trim(), style: 'principal', avantFermeture: enregistrer && (() => !champ.value.trim() || enregistrer(champ.value.trim())) },
    ],
    auMontage: ({ boutons }) => {
      // preventDefault : sinon la même frappe « Entrée » activait le bouton qui retrouve le focus, et la fenêtre se rouvrait.
      champ.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); boutons.at(-1).click(); } });
    },
  });
  return r ? r : null;
}

// ---------------------------------------------------------------- stockage local (préférences de l'appareil)

export function lirePreference(cle, defaut = null) {
  try { return localStorage.getItem(`chevalier-os.${cle}`) ?? defaut; } catch { return defaut; }
}
export function ecrirePreference(cle, valeur) {
  try { localStorage.setItem(`chevalier-os.${cle}`, valeur); } catch { /* stockage indisponible */ }
}

export function reduireAnimations() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function estTelephone() {
  return window.matchMedia('(max-width: 767px)').matches;
}

// ---------------------------------------------------------------- menu contextuel ("⋯")

// Retire le menu ouvert ET ses écoutes : retiré seul de la page, il continuait à capter Tab et Échap (touche Tab morte après un second clic sur son bouton).
let detacherMenu = null;

/**
 * Petit menu flottant sous un élément (ou au-dessus avec `{ placement: 'haut' }`, pour un bouton placé en bas de l'écran).
 * `alignement` : bord du bouton sur lequel le menu s'aligne, 'droite' (défaut) ou 'gauche' (« + Nouveau », en haut à gauche).
 * items : [{ libelle, icone, action, danger, desactive }] ; autres éléments possibles :
 *  - { texte } : ligne d'information, non cliquable (ex. l'adresse e-mail) ;
 *  - { separateur: true } : fine ligne de séparation ;
 *  - { noeud } : bouton déjà fabriqué (ex. la bascule de thème, le Mode test ; garde son `role` s'il en a un) ; le menu reste ouvert quand on l'utilise.
 * Se ferme au clic extérieur (souris ou toucher), à Échap et au choix d'une entrée ; le focus revient alors à `ancre`.
 * Clavier : flèches et Tab passent d'une entrée à l'autre, Entrée choisit. Renvoie la fonction de fermeture.
 */
export function ouvrirMenu(ancre, items, { placement = 'bas', id = null, alignement = 'droite' } = {}) {
  detacherMenu?.();
  document.querySelector('.menu-pop')?.remove();
  const menu = h('div', { class: 'menu-pop', role: 'menu', id, dataset: { placement } });
  const detacher = () => {
    menu.remove();
    document.removeEventListener('pointerdown', surClicExterieur, true);
    document.removeEventListener('keydown', surTouche, true);
    ancre.setAttribute?.('aria-expanded', 'false');
  };
  const fermer = () => {
    detacher();
    ancre.focus?.();
  };
  function surClicExterieur(e) { if (!menu.contains(e.target) && !ancre.contains(e.target)) fermer(); }
  function surTouche(e) {
    if (e.key === 'Escape') { e.stopPropagation(); fermer(); }
    const avance = e.key === 'ArrowDown' || (e.key === 'Tab' && !e.shiftKey);
    if (avance || e.key === 'ArrowUp' || (e.key === 'Tab' && e.shiftKey)) {
      e.preventDefault();
      const liste = [...menu.querySelectorAll('button:not(:disabled)')];
      const i = liste.indexOf(document.activeElement);
      liste[(i + (avance ? 1 : -1) + liste.length) % liste.length]?.focus();
    }
  }
  for (const it of items) {
    if (!it) continue; // entrée absente (« Marquer comme test » hors Mode test)
    if (it.separateur) { menu.append(h('div', { class: 'menu-pop-separateur', role: 'separator' })); continue; }
    if (it.texte !== undefined) { menu.append(h('div', { class: 'menu-pop-texte', role: 'presentation' }, it.texte)); continue; }
    if (it.noeud) { if (!it.noeud.hasAttribute('role')) it.noeud.setAttribute('role', 'menuitem'); menu.append(it.noeud); continue; }
    menu.append(h('button', {
      type: 'button', role: 'menuitem', 'aria-label': it.nomAccessible ?? null, class: `menu-pop-entree${it.danger ? ' danger' : ''}`, disabled: !!it.desactive, title: it.titreInfo ?? null, // titreInfo : la phrase qui dit pourquoi l'entrée est grisée
      onclick: () => { fermer(); it.action?.(); },
    }, it.icone ? icone(it.icone, { taille: 16 }) : null, it.libelle, it.nombre !== undefined && it.nombre !== null ? h('span', { class: 'menu-pop-nombre' }, String(it.nombre)) : null));
  }
  document.body.append(menu);
  detacherMenu = detacher;
  const r = ancre.getBoundingClientRect();
  const l = menu.offsetWidth;
  if (placement === 'haut') {
    menu.style.top = `${Math.max(8, r.top - menu.offsetHeight - 6)}px`;
    menu.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - l - 8))}px`;
  } else {
    menu.style.top = `${Math.min(r.bottom + 6, window.innerHeight - menu.offsetHeight - 8)}px`;
    menu.style.left = `${Math.max(8, Math.min(alignement === 'gauche' ? r.left : r.right - l, window.innerWidth - l - 8))}px`;
  }
  ancre.setAttribute?.('aria-expanded', 'true');
  document.addEventListener('pointerdown', surClicExterieur, true);
  document.addEventListener('keydown', surTouche, true);
  menu.querySelector('button:not(:disabled)')?.focus();
  return fermer;
}

// ---------------------------------------------------------------- le « … » annonce son contenu (28/12/2026)

const GLYPHE_COCHE = /^✓\s*/;

/** « Autres actions : Modifier, Archiver (grisé), Supprimer » : le nom d'un bouton à menu, à partir des entrées données à ouvrirMenu. Séparateurs et lignes d'information ignorés ; une entrée grisée est dite. */
export function libelleDuMenu(base, items) {
  const noms = (items ?? []).filter((it) => it && !it.separateur && it.texte === undefined).map((it) => {
    const nom = String((it.noeud ? it.noeud.textContent : it.libelle) ?? '').trim().replace(GLYPHE_COCHE, '');
    return nom && it.desactive ? `${nom} (grisé)` : nom;
  }).filter(Boolean);
  if (!noms.length) return base;
  return `${base}${base.includes(' : ') ? ' — ' : ' : '}${noms.join(', ')}`;
}

/**
 * Tout bouton « … » passe par ici : son nom accessible et sa bulle annoncent le contenu du menu, pour qu'on (un assistant qui pilote l'écran compris) le sache sans l'ouvrir.
 * `entrees` : la MÊME fonction que celle qui ouvre le menu (jamais une liste recopiée). Le nom commence par l'`aria-label` posé sur le bouton.
 * Le nom est recalculé au survol, au focus, et quand l'écran le demande (`bouton.majAnnonce()`, ou l'évènement `menus:a-rafraichir` sur le document). Aucun changement visuel.
 */
export function annoncerMenu(bouton, entrees) {
  const base = bouton.getAttribute('aria-label') || 'Autres actions';
  bouton.majAnnonce = () => {
    const nom = libelleDuMenu(base, entrees());
    bouton.setAttribute('aria-label', nom);
    bouton.title = nom;
  };
  bouton.dataset.annonceMenu = '';
  bouton.addEventListener('pointerenter', bouton.majAnnonce);
  bouton.addEventListener('focus', bouton.majAnnonce);
  bouton.majAnnonce();
  return bouton;
}
globalThis.document?.addEventListener?.('menus:a-rafraichir', () => document.querySelectorAll('[data-annonce-menu]').forEach((b) => b.majAnnonce?.()));

/**
 * La suppression d'une fiche (29/12/2026) : tout en bas, après un trait, jamais en haut ni dans un « … ». `raison` : la phrase montrée quand le bouton est grisé.
 */
export function zoneSuppression({ libelle = 'Supprimer définitivement', surClic, desactive = false, raison = null, action = 'supprimer-fiche' }) {
  return h('div', { class: 'zone-suppression' },
    h('button', { type: 'button', class: 'bouton bouton-danger', disabled: desactive, title: raison, dataset: { action }, onclick: surClic }, icone('trash-2', { taille: 16 }), libelle),
    raison ? h('p', { class: 'aide', dataset: { role: 'raison-suppression' } }, raison) : null);
}

// ---------------------------------------------------------------- champ de saisie intelligent

/**
 * Champ intelligent : on tape, il propose les valeurs existantes (voir logique.js : rechercherSuggestions).
 * options :
 *  - fournir(saisie) : { resultats: [{ id, libelle, sousTitre?, segments }], creer?: texte } ou
 *                      { groupes: [{ titre, resultats }], creer?: texte }
 *  - surChoix(element, info) : appelé quand on choisit un résultat (null quand le choix est effacé ; info.effacement = vrai quand c'est la croix ou effacer(), faux si on a seulement tapé)
 *  - surCreation(texte) : (async) crée la valeur et renvoie un élément { id, libelle } (ou null)
 *  - multiple : plusieurs valeurs, affichées en pastilles ; valeur : élément initial (ou liste si multiple)
 *  - libre : le texte tapé est la valeur (ville) ; texteInitial
 *  - ouvrirAuFocus : la liste s'ouvre dès qu'on entre dans le champ (liste courte et fermée, comme les familles d'articles) ; avec un choix déjà fait, elle montre tout
 *  - lienDe(element) : adresse (« #/… ») d'un résultat, ou null. Avec une adresse, la ligne est un vrai lien (clic droit, Cmd/Ctrl+clic et clic molette ouvrent un nouvel onglet) ; le clic simple garde le comportement de surChoix. Sans adresse : ligne ordinaire. Jamais pour « Créer… » (un bouton).
 *  - messageVide(saisie) : élément ou texte affiché dans la liste quand rien ne correspond à ce qu'on a tapé (non sélectionnable ; il peut contenir un lien)
 *  - libelleCreer / creerToujours / cases (facultatifs, sans effet si absents ; 05/12/2026, cadres de la décision d'une facture) : `libelleCreer` = texte fixe de la ligne « Créer » (défaut : « Créer « texte » ») ;
 *    `creerToujours` = la ligne « Créer » (avec surCreation) est toujours la dernière ligne de la liste, même sans texte tapé et même sans résultat ; `cases` = une case à cocher visuelle à gauche de chaque ligne, cochée sur le choix courant
 *  - un résultat avec `favori: true` porte une petite étoile jaune ; `finFavoris: true` met un trait fin dessous (achatscommun/favoris.js : favorisEnTete)
 * Clavier : flèches, Entrée sur la ligne active, Échap ; la souris et le toucher choisissent directement.
 */
export function champIntelligent({
  etiquette = '', placeholder = '', icone: nomIcone = null, multiple = false, fournir, surChoix = () => {},
  surCreation = null, valeur = null, texteInitial = '', libre = false, surSaisie = () => {}, autofocus = false, id = null,
  classe = '', ariaDescription = null, ouvrirAuFocus = false, messageVide = null, lienDe = null, libelleCreer = null, creerToujours = false, cases = false, pied = null,
} = {}) {
  const idListe = `sug-${Math.random().toString(36).slice(2, 8)}`;
  let choix = multiple ? [...(valeur || [])] : (valeur || null);
  let actif = -1;
  let options = []; // éléments <li role=option> actuels
  let donnees = []; // résultats correspondants (ou { creer })

  const entree = h('input', {
    type: 'text', class: 'champ champ-intelligent-saisie', role: 'combobox', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false',
    'aria-label': etiquette || placeholder, 'aria-autocomplete': 'list', 'aria-expanded': 'false', 'aria-controls': idListe,
    'aria-describedby': ariaDescription, placeholder, id, autofocus: autofocus || null,
  });
  const liste = h('ul', { class: 'suggestions', id: idListe, role: 'listbox', 'aria-label': `Suggestions : ${etiquette || placeholder || 'liste'}`, hidden: true });
  const pastilles = h('span', { class: 'champ-intelligent-pastilles' });
  const effacer = h('button', { type: 'button', class: 'champ-intelligent-effacer', 'aria-label': 'Effacer', hidden: true, tabindex: '-1',
    onclick: () => { definir(null, { effacement: true }); entree.focus(); } }, icone('x', { taille: 14 }));
  const racine = h('div', { class: `champ-intelligent${multiple ? ' multiple' : ''} ${classe}` },
    nomIcone ? icone(nomIcone, { taille: 16, classe: 'champ-intelligent-icone' }) : null,
    multiple ? h('div', { class: 'champ-intelligent-zone champ' }, pastilles, entree) : entree,
    multiple ? null : effacer, liste);

  function rendrePastilles() {
    entree.placeholder = choix.length ? '' : placeholder;
    remplir(pastilles, ...choix.map((el) => h('span', { class: 'pastille-choix', style: el.couleur ? { '--couleur': el.couleur } : null },
      el.libelle,
      h('button', { type: 'button', class: 'pastille-retrait', 'aria-label': `Retirer ${el.libelle}`, tabindex: '-1',
        onclick: (e) => { e.stopPropagation(); choix = choix.filter((x) => x.id !== el.id); rendrePastilles(); surChoix(choix); } }, icone('x', { taille: 12 })))));
  }
  function synchroniser() {
    if (multiple) rendrePastilles();
    else {
      entree.value = choix ? choix.libelle : (libre ? entree.value : '');
      effacer.hidden = !choix;
      racine.classList.toggle('a-un-choix', !!choix);
    }
  }
  function fermerListe() {
    liste.hidden = true;
    entree.setAttribute('aria-expanded', 'false');
    entree.removeAttribute('aria-activedescendant');
    actif = -1;
  }
  function activer(i) {
    actif = i;
    options.forEach((o, k) => { o.classList.toggle('actif', k === i); o.setAttribute('aria-selected', String(k === i)); });
    if (i >= 0 && options[i]) { entree.setAttribute('aria-activedescendant', options[i].id); options[i].scrollIntoView?.({ block: 'nearest' }); }
    else entree.removeAttribute('aria-activedescendant');
  }
  function ligne(el, k) {
    const lib = el.segments ? el.segments.map((s) => (s.fort ? h('strong', {}, s.texte) : s.texte)) : el.libelle;
    const coche = cases && !multiple && choix && choix.id === el.id;
    // `el.icone` (recherche globale : l'icône du type, posée par le groupe), `el.touches` (touches rappelées dans le pied) : sans effet pour les autres champs.
    const contenu = [
      cases ? h('span', { class: `suggestion-case${coche ? ' cochee' : ''}`, 'aria-hidden': 'true', dataset: { role: 'case' } }, coche ? icone('check', { taille: 12 }) : null) : null,
      el.couleur ? h('span', { class: 'puce-couleur', style: { background: el.couleur } }) : null,
      el.icone ? h('span', { class: 'suggestion-icone' }, icone(el.icone, { taille: 16 })) : null,
      h('span', { class: 'suggestion-texte' }, h('span', { class: 'suggestion-libelle' }, lib), el.sousTitre ? h('span', { class: 'suggestion-sous' }, el.sousTitre) : null),
      el.favori ? h('span', { class: 'marque-favori est-favori', title: 'En favori', dataset: { role: 'marque-favori' } }, icone('star', { taille: 14 }), h('span', { class: 'sr-only' }, 'en favori')) : null,
      el.touches ? h('span', { class: 'suggestion-touches', 'aria-hidden': 'true' }, ...['↑', '↓', 'Échap'].map((t) => h('kbd', {}, t))) : null,
    ];
    let href = null;
    try { href = lienDe ? lienDe(el) : null; } catch { href = null; }
    if (!href) {
      const li = h('li', { class: `suggestion${cases ? ' avec-case' : ''}${coche ? ' coche' : ''}${el.classe ? ` ${el.classe}` : ''}`, role: 'option', id: `${idListe}-${k}`, 'aria-selected': 'false', 'aria-checked': cases ? String(!!coche) : null,
        onmousedown: (e) => e.preventDefault(), onclick: () => choisir(k) }, ...contenu);
      return { ligne: li, option: li };
    }
    // Vrai lien : l'option est le <a> (rôle option), posé dans un <li> neutre pour que la liste reste valide.
    // Clic simple : comportement habituel ; Cmd/Ctrl/Maj/Alt ou clic molette : le navigateur ouvre l'onglet, la recherche reste.
    const a = h('a', { class: `suggestion suggestion-lien${el.classe ? ` ${el.classe}` : ''}`, role: 'option', id: `${idListe}-${k}`, 'aria-selected': 'false', href, tabindex: '-1',
      onmousedown: (e) => e.preventDefault(),
      onclick: (e) => {
        if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        choisir(k);
      } }, ...contenu);
    return { ligne: h('li', { role: 'presentation', class: 'suggestion-ligne' }, a), option: a };
  }
  /** Une ligne d'état de la recherche : `erreur` (rouge doux), `indisponible` (grise, avec un ⓘ qui dit pourquoi) ou `attente` (grise) ; « Réessayer » si `reessayer`. Jamais la couleur seule : le texte dit l'état. */
  function ligneStatut(st) {
    const erreur = st.etat === 'erreur';
    const etat = erreur || st.etat === 'attente' ? st.etat : 'indisponible';
    return h('li', { class: `suggestion-statut ${erreur ? 'erreur' : 'indisponible'}`, role: 'presentation', dataset: { role: 'statut-recherche', etat },
      onmousedown: (e) => {
        // Un clic sur le ⓘ ne ferme plus la liste : le ⓘ prend le focus (sinon le champ le perd et la liste se ferme avant que la bulle ne s'ouvre).
        e.preventDefault();
        const info = e.target.closest?.('.bouton-info');
        if (info) info.focus({ preventScroll: true });
      } },
    h('span', { class: 'suggestion-statut-texte' }, st.texte),
    !erreur && st.info ? iconeInfo(st.info, 'recherche') : null,
    st.reessayer ? h('button', { type: 'button', class: 'bouton bouton-secondaire bouton-petit', dataset: { role: 'reessayer-recherche' }, onmousedown: (e) => e.preventDefault(), onclick: () => { st.relancer?.(); ouvrir(); entree.focus(); } }, 'Réessayer') : null);
  }
  function ouvrir(depuisFocus = false) {
    const saisie = depuisFocus && choix && !multiple ? '' : entree.value;
    const r = fournir(saisie) || {};
    const groupes = r.groupes || [{ titre: null, resultats: r.resultats || [] }];
    remplir(liste);
    options = [];
    donnees = [];
    for (const g of groupes) {
      if (!g.resultats.length) continue;
      if (g.titre) liste.append(h('li', { class: 'suggestion-groupe', role: 'presentation' }, g.titre));
      for (const el0 of g.resultats) {
        const el = g.icone && !el0.icone ? { ...el0, icone: g.icone } : el0;
        const k = donnees.length;
        donnees.push(el);
        const { ligne: li, option } = ligne(el, k);
        options.push(option);
        liste.append(li);
        if (el.finFavoris) liste.append(h('li', { class: 'favori-sep', role: 'presentation' })); // trait fin entre les favoris et les autres
      }
    }
    const sansResultat = !options.length;
    const avecCreer = !!surCreation && (!!r.creer || creerToujours);
    // Défaut : « Aucun résultat » seulement s'il n'y a ni résultat ni ligne « Créer ». Avec `creerToujours`, il s'affiche au-dessus de la ligne « Créer » (qui reste toujours là).
    const vide = sansResultat && (!avecCreer || creerToujours) && messageVide ? messageVide(saisie) : null;
    if (vide) liste.append(h('li', { class: 'suggestion-vide', role: 'presentation', onmousedown: (e) => { if (!e.target.closest('a')) e.preventDefault(); } }, vide));
    if (avecCreer) {
      const k = donnees.length;
      donnees.push({ creer: r.creer ?? '' });
      const li = h('li', { class: `suggestion suggestion-creer${libelleCreer ? ' creer-fixe' : ''}`, role: 'option', id: `${idListe}-${k}`, 'aria-selected': 'false',
        onmousedown: (e) => e.preventDefault(), onclick: () => choisir(k) },
      libelleCreer ? h('span', { class: 'suggestion-plus', 'aria-hidden': 'true' }, icone('plus', { taille: 12 })) : icone('plus', { taille: 14 }),
      h('span', { class: 'suggestion-texte' }, libelleCreer ?? `Créer « ${r.creer} »`));
      options.push(li);
      liste.append(li);
    }
    // Recherche globale (décision 14) : un type qui n'a pas pu être cherché, ou pas encore branché, est DIT sous les résultats (jamais ignoré en silence).
    const statuts = r.statuts || [];
    for (const st of statuts) liste.append(ligneStatut(st));
    // Pied de liste (« Voir tous les résultats pour … ») : une vraie option (flèches, Entrée, lien), seulement s'il y a au moins un résultat.
    const piedEl = pied && options.length ? pied(saisie) : null;
    if (piedEl) {
      const k = donnees.length;
      donnees.push(piedEl);
      const { ligne: li, option } = ligne({ ...piedEl, classe: 'suggestion-pied', touches: true }, k);
      options.push(option);
      liste.append(li);
    }
    const aucun = !options.length && !vide && !statuts.length;
    liste.hidden = aucun;
    entree.setAttribute('aria-expanded', String(!aucun));
    actif = -1;
    entree.removeAttribute('aria-activedescendant');
  }
  /** Des résultats arrivés après la frappe (réponse du serveur) : la liste OUVERTE se redessine et garde le choix fait aux flèches ; une liste fermée (Échap) le reste. */
  function redessiner() {
    if (liste.hidden) return;
    const cle = (d) => (d?.pied ? 'pied' : d?.chemin ?? d?.libelle);
    const avant = cle(donnees[actif]);
    ouvrir();
    const i = avant === undefined ? -1 : donnees.findIndex((d) => cle(d) === avant);
    if (i >= 0) activer(i);
  }
  const creationsEnCours = new Set();   // textes en train d'être créés : une seconde Entrée ou un second clic ne crée pas une deuxième fiche
  async function choisir(k) {
    const d = donnees[k];
    if (!d) return;
    let el = d;
    if (d.creer !== undefined) {
      if (creationsEnCours.has(d.creer)) return;
      creationsEnCours.add(d.creer);
      try { el = await surCreation(d.creer); } finally { creationsEnCours.delete(d.creer); }
      if (!el) return;
    }
    if (multiple) {
      if (!choix.some((x) => x.id === el.id)) choix = [...choix, el];
      entree.value = '';
      rendrePastilles();
      fermerListe();
      surChoix(choix);
      entree.focus();
    } else {
      choix = el;
      synchroniser();
      fermerListe();
      surChoix(el);
    }
  }
  /** `info` (facultatif) est transmis à surChoix : { effacement: true } = le choix a été retiré exprès (croix, effacer()), pas par la frappe. */
  function definir(el, info) {
    choix = multiple ? (el || []) : el;
    if (!multiple && !el) entree.value = '';
    synchroniser();
    surChoix(choix, info);
  }
  /** Change ce qui est affiché SANS appeler surChoix (la valeur vient d'ailleurs, rien à enregistrer). */
  function afficher(el) {
    choix = multiple ? (el || []) : el;
    if (!multiple && !el) entree.value = '';
    synchroniser();
  }

  entree.addEventListener('focus', () => clearTimeout(minuteurBlur));
  entree.addEventListener('input', () => {
    clearTimeout(minuteurBlur);
    // `cases` (liste à cocher) : taper filtre seulement ; le choix reste (case cochée) jusqu'à un autre choix ou la croix.
    if (!multiple && !cases && choix && entree.value !== choix.libelle) { choix = null; effacer.hidden = true; racine.classList.remove('a-un-choix'); surChoix(null); }
    surSaisie(entree.value);
    ouvrir();
  });
  entree.addEventListener('focus', () => {
    if (cases && !multiple && choix) entree.value = ''; // le placeholder (« Chercher ») invite à taper ; le choix reste coché dans la liste
    if (ouvrirAuFocus && !multiple) { entree.select?.(); ouvrir(true); } else if (entree.value && !choix && !multiple) ouvrir();
  });
  if (ouvrirAuFocus && !multiple) entree.addEventListener('click', () => { if (liste.hidden) ouvrir(true); });
  entree.addEventListener('keydown', (e) => {
    const ouverte = !liste.hidden;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!ouverte) ouvrir();
      if (!options.length) return;
      e.preventDefault();
      activer((actif + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length);
    } else if (e.key === 'Enter' && ouverte && actif >= 0) {
      e.preventDefault();
      choisir(actif);
    } else if (e.key === 'Escape' && ouverte) {
      e.stopPropagation();
      fermerListe();
    } else if (e.key === 'Backspace' && multiple && !entree.value && choix.length) {
      choix = choix.slice(0, -1);
      rendrePastilles();
      surChoix(choix);
    }
  });
  // La liste se ferme un instant après la perte du focus (le clic sur une suggestion a le temps d'aboutir) ;
  // si on revient dans le champ entre temps, cette fermeture différée est annulée.
  let minuteurBlur = null;
  // Le focus peut passer sur un ⓘ ou « Réessayer » de la liste : elle reste ouverte tant que le focus est dans le champ ou dans elle.
  liste.addEventListener('focusin', () => clearTimeout(minuteurBlur));
  liste.addEventListener('focusout', (e) => { if (!racine.contains(e.relatedTarget)) minuteurBlur = setTimeout(() => fermerListe(), 120); });
  entree.addEventListener('blur', () => { minuteurBlur = setTimeout(() => { fermerListe(); if (cases && !multiple && choix) synchroniser(); }, 120); }); // `cases` : sans nouveau choix, le champ redit le choix courant

  if (texteInitial) entree.value = texteInitial;
  synchroniser();
  return {
    element: racine,
    entree,
    redessiner,
    /** Choix courant : élément (ou liste si multiple), null si aucun. */
    choix: () => choix,
    texte: () => entree.value.trim(),
    definir,
    afficher,
    effacer: () => definir(multiple ? [] : null, { effacement: true }),
    focus: () => entree.focus(),
    fermer: fermerListe,
  };
}

/**
 * Petite icône « i » qui explique une étape ou une phase (le texte écrit dans les Réglages, ou l'explication d'un indicateur : `roleTexte` change le `data-role` de la bulle) : au survol sur ordinateur, au toucher sur téléphone
 * (un clic affiche le texte). Rien si l'explication est vide.
 */
export function iconeInfo(texte, nom = '', { roleTexte = null, garderLignes = false } = {}) {
  const t = String(texte ?? '').replace(/\s+/g, ' ').trim();
  if (!t) return null;
  // `garderLignes` : un retour à la ligne du texte reste un retour à la ligne dans la bulle (une phrase par ligne, ex. le détail du montant de l'affaire) ; la bulle lue à voix haute reste sur une ligne.
  const affiche = garderLignes ? String(texte).split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n') : t;
  // Même comportement partout : la bulle s'affiche au survol (souris), au focus (clavier) et au toucher (téléphone) ; Échap ou un clic ailleurs la ferme.
  const bulle = h('span', { class: 'bulle-info', role: 'tooltip', dataset: { role: roleTexte || 'bulle-info' }, ...(garderLignes ? { style: { whiteSpace: 'pre-line' } } : {}) }, affiche);
  const bouton = h('button', { type: 'button', class: 'bouton-info', 'aria-label': `Explication${nom ? ` : ${nom}` : ''} : ${t}`, 'data-role': 'info' }, icone('info', { taille: 14 }), bulle);
  const placer = () => { // la bulle reste dans l'écran (téléphone : l'icône peut être près d'un bord)
    const r = bouton.getBoundingClientRect();
    const largeur = Math.min(280, window.innerWidth - 24);
    bulle.style.width = `${largeur}px`;
    bulle.style.left = `${Math.max(12, Math.min(r.left + r.width / 2 - largeur / 2, window.innerWidth - largeur - 12))}px`;
    bulle.style.top = `${r.bottom + 8}px`;
    const haut = bulle.offsetHeight; // mesurée une fois la bulle affichée : trop longue pour le dessous, elle s'ouvre au-dessus de l'icône quand il y a plus de place
    if (r.bottom + 8 + haut > window.innerHeight - 12 && r.top > window.innerHeight - r.bottom) bulle.style.top = `${Math.max(12, r.top - 8 - haut)}px`;
  };
  // Au toucher, un appui ailleurs ferme la bulle (le « blur » n'arrive pas toujours sur un téléphone).
  const fermerSiAilleurs = (e) => { if (!bouton.contains(e.target)) fermer(); };
  const ouvrir = () => { bouton.classList.add('ouvert'); placer(); document.addEventListener('pointerdown', fermerSiAilleurs, true); };
  function fermer() { bouton.classList.remove('ouvert'); document.removeEventListener('pointerdown', fermerSiAilleurs, true); }
  bouton.addEventListener('mouseenter', ouvrir);
  bouton.addEventListener('mouseleave', () => { if (document.activeElement !== bouton) fermer(); });
  bouton.addEventListener('focus', ouvrir);
  bouton.addEventListener('blur', fermer);
  // Échap n'est gardé que s'il ferme la bulle : bulle déjà fermée, il ferme la fenêtre autour.
  bouton.addEventListener('keydown', (e) => { if (e.key === 'Escape' && bouton.classList.contains('ouvert')) { e.stopPropagation(); fermer(); } });
  bouton.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); if (bouton.classList.contains('ouvert') && document.activeElement !== bouton) fermer(); else ouvrir(); });
  return bouton;
}

/**
 * Donnée manquante (règle de Jérôme du 02/12/2026, docs/consignes-ui.md) : la case montre « – » suivi du ⓘ commun (`iconeInfo`), dont la bulle dit POURQUOI la valeur manque
 * et, quand c'est possible, quoi faire. `nom` : le libellé de la case (colonne, ligne), lu à voix haute avec la raison. Une donnée manquante sans raison est interdite
 * (verrou : aucun appel du dépôt ne passe une raison vide en dur, tests/achatschantiers-logique.test.js). Si une raison vide arrive quand même (donnée inattendue), l'écran
 * ne casse pas : repli sur la bulle « Raison non précisée. » et une erreur dans la console (jamais un tiret seul, jamais d'exception en production).
 * Le tiret est caché des lecteurs d'écran : la raison est déjà dans l'étiquette du bouton.
 */
export const RAISON_NON_PRECISEE = 'Raison non précisée.';
export function valeurManquante(pourquoi, nom = '') {
  let raison = String(pourquoi ?? '').replace(/\s+/g, ' ').trim();
  if (!raison) {
    console.error(`valeurManquante : une donnée manquante dit toujours pourquoi (raison vide${nom ? `, case « ${nom} »` : ''}).`);
    raison = RAISON_NON_PRECISEE;
  }
  return h('span', { class: 'valeur-manquante', dataset: { role: 'donnee-manquante' } }, h('span', { 'aria-hidden': 'true' }, '–'), iconeInfo(raison, nom));
}

/**
 * Règle des icônes (22/12/2026, docs/consignes-ui.md) : CORBEILLE, avec confirmation, pour SUPPRIMER une ligne enregistrée ; CROIX pour ENLEVER un élément d'une liste sans rien détruire.
 * LE bouton corbeille commun : icône seule, nom accessible « Supprimer « nom » », infobulle « Supprimer ». La confirmation est faite par l'appelant (`onclick`).
 */
export function boutonCorbeille({ nom = '', onclick, disabled = false, action = 'supprimer' } = {}) {
  return h('button', { type: 'button', class: 'bouton-icone bouton-corbeille', title: 'Supprimer', 'aria-label': `Supprimer « ${nom} »`, disabled, dataset: { action }, onclick }, icone('trash-2', { taille: 16 }));
}
