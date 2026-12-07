/*
 * Iconos estilo "blip" (originales, dibujados a mano en SVG).
 * Cada glifo se dibuja en una caja de 24x24 y se centra dentro de un
 * círculo oscuro con un anillo del color de la categoría.
 */
(function () {
  const S = 'stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"';

  const CATEGORIES = {
    // ---- Tiendas ----
    tienda: {
      label: 'Tienda 24h', group: 'Tiendas', color: '#3ddc84',
      glyph: `<path d="M5 8h14l-1.2 13H6.2z" fill="#fff"/><path d="M9 8V6.5a3 3 0 0 1 6 0V8" ${S}/>`
    },
    ropa: {
      label: 'Ropa', group: 'Tiendas', color: '#b388ff',
      glyph: `<path d="M8.5 3 3 6l2 4.5 2.5-1V21h9V9.5l2.5 1L21 6l-5.5-3c-.8 1.6-2 2.4-3.5 2.4S9.3 4.6 8.5 3z" fill="#fff"/>`
    },
    armas: {
      label: 'Armería', group: 'Tiendas', color: '#ff5252',
      glyph: `<circle cx="12" cy="12" r="6.5" ${S}/><path d="M12 2.5v5M12 16.5v5M2.5 12h5M16.5 12h5" ${S}/><circle cx="12" cy="12" r="1.6" fill="#fff"/>`
    },
    peluqueria: {
      label: 'Peluquería', group: 'Tiendas', color: '#ff80ab',
      glyph: `<circle cx="6.5" cy="17.5" r="3" ${S}/><circle cx="17.5" cy="17.5" r="3" ${S}/><path d="M8.6 15.4 18 3M15.4 15.4 6 3" ${S}/>`
    },
    tatuajes: {
      label: 'Tatuajes', group: 'Tiendas', color: '#40c4ff',
      glyph: `<path d="M12 2.5c3.8 5.6 6.5 8.7 6.5 12.3a6.5 6.5 0 0 1-13 0c0-3.6 2.7-6.7 6.5-12.3z" fill="#fff"/>`
    },
    garaje: {
      label: 'Concesionario', group: 'Tiendas', color: '#ffd740',
      glyph: `<path d="M4 11.5 6.3 6h11.4l2.3 5.5h.5V18h-2v2h-3v-2H8.5v2h-3v-2h-2v-6.5z" fill="#fff"/><path d="M7 11.2 8.3 8h7.4l1.3 3.2z" fill="#0c0f14"/><circle cx="7.3" cy="14.6" r="1.3" fill="#0c0f14"/><circle cx="16.7" cy="14.6" r="1.3" fill="#0c0f14"/>`
    },

    // ---- Servicios ----
    gasolinera: {
      label: 'Gasolinera', group: 'Servicios', color: '#ffab40',
      glyph: `<rect x="4" y="3" width="10" height="18" rx="1.5" fill="#fff"/><rect x="6" y="5.5" width="6" height="4.5" rx=".6" fill="#0c0f14"/><path d="M14 8h2.5l2.5 2.5v7.5a1.5 1.5 0 0 1-3 0v-4h-2" ${S} stroke-width="1.8"/>`
    },
    taller: {
      label: 'Taller', group: 'Servicios', color: '#90a4ae',
      glyph: `<path d="M20.5 6.8a5 5 0 0 1-6.6 4.6L6.3 19a1.9 1.9 0 0 1-2.7-2.7l7.6-7.6a5 5 0 0 1 6.2-6.3l-3 3 .5 2.7 2.7.5z" fill="#fff"/>`
    },
    banco: {
      label: 'Banco / Cajero', group: 'Servicios', color: '#00e676',
      glyph: `<path d="M16 7.2c-.8-1.2-2.3-1.9-4-1.9-2.2 0-3.8 1.1-3.8 2.8 0 4 7.8 2 7.8 6 0 1.8-1.7 3-4 3-1.8 0-3.4-.8-4.2-2.1M12 3v18" ${S} stroke-width="2.4"/>`
    },
    hospital: {
      label: 'Hospital', group: 'Servicios', color: '#ff1744',
      glyph: `<path d="M9 3h6v6h6v6h-6v6H9v-6H3V9h6z" fill="#fff"/>`
    },
    policia: {
      label: 'Policía', group: 'Servicios', color: '#448aff',
      glyph: `<path d="M12 2.5 19.5 5.3v5.9c0 4.8-3.2 8.6-7.5 10.3-4.3-1.7-7.5-5.5-7.5-10.3V5.3z" fill="#fff"/><path d="m12 7.5 1.3 2.7 3 .4-2.2 2 .6 3L12 14.2l-2.7 1.4.6-3-2.2-2 3-.4z" fill="#0c0f14"/>`
    },
    casa: {
      label: 'Casa / Refugio', group: 'Servicios', color: '#ffffff',
      glyph: `<path d="M12 3 21 11h-2.8v10h-4.3v-6h-3.8v6H5.8V11H3z" fill="#fff"/>`
    },

    // ---- Ocio ----
    comida: {
      label: 'Comida', group: 'Ocio', color: '#ff9100',
      glyph: `<path d="M7 2.5v19M4.5 2.5v5a2.5 2.5 0 0 0 5 0v-5M17 21.5V2.5c-2.5 1-3.5 4-3.5 8.5H17" ${S}/>`
    },
    bar: {
      label: 'Bar / Club', group: 'Ocio', color: '#e040fb',
      glyph: `<path d="M4 4h16l-8 9z" fill="#fff"/><path d="M12 13v7.5M8 21h8" ${S}/>`
    },
    playa: {
      label: 'Playa', group: 'Ocio', color: '#18ffff',
      glyph: `<path d="M3 11a9 9 0 0 1 18 0z" fill="#fff"/><path d="M12 11v10M8 21h8" ${S}/>`
    },

    // ---- Transporte ----
    aeropuerto: {
      label: 'Aeropuerto', group: 'Transporte', color: '#80d8ff',
      glyph: `<path d="M21 15.5v-2l-8-5V4a1.5 1.5 0 0 0-3 0v4.5l-8 5v2l8-2.5v5L8 19.5V21l3.5-1 3.5 1v-1.5L13 18v-5z" fill="#fff" transform="translate(.5 0)"/>`
    },
    puerto: {
      label: 'Puerto / Muelle', group: 'Transporte', color: '#4dd0e1',
      glyph: `<circle cx="12" cy="5" r="2.2" ${S}/><path d="M12 7.2v14M7.5 11h9M4.5 13.5a7.5 7.5 0 0 0 15 0" ${S}/>`
    },

    // ---- Puntos ----
    mision: {
      label: 'Misión', group: 'Puntos', color: '#ffea00',
      glyph: `<path d="m12 2.5 2.9 6.2 6.6.7-5 4.5 1.4 6.6L12 17.2l-5.9 3.3 1.4-6.6-5-4.5 6.6-.7z" fill="#fff"/>`
    },
    coleccionable: {
      label: 'Coleccionable', group: 'Puntos', color: '#1de9b6',
      glyph: `<path d="M12 2.5 19.5 12 12 21.5 4.5 12z" fill="#fff"/><path d="M12 2.5v19M4.5 12h15" stroke="#0c0f14" stroke-width="1"/>`
    },
    poi: {
      label: 'Punto de interés', group: 'Puntos', color: '#ff3d8b',
      glyph: `<circle cx="12" cy="12" r="5.5" fill="#fff"/>`
    }
  };

  /** SVG de un blip para una categoría. */
  function blipSVG(catId) {
    const c = CATEGORIES[catId] || CATEGORIES.poi;
    return `<svg class="blip" viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg">
      <circle cx="16" cy="16" r="14" fill="#0c0f14" stroke="${c.color}" stroke-width="2.5"/>
      <g transform="translate(7 7) scale(.75)">${c.glyph}</g>
    </svg>`;
  }

  /** Marcador de punto de ruta (waypoint). */
  function waypointSVG() {
    return `<svg viewBox="0 0 32 42" xmlns="http://www.w3.org/2000/svg">
      <path d="M16 41C16 41 3 25.5 3 15.5a13 13 0 0 1 26 0C29 25.5 16 41 16 41z" fill="#c93cff" stroke="#fff" stroke-width="2"/>
      <path d="M11 9v14M11 9.5h10l-2.5 3.5 2.5 3.5H11" fill="#fff" stroke="#fff" stroke-width="2" stroke-linejoin="round"/>
    </svg>`;
  }

  window.IFRUT_ICONS = { CATEGORIES, blipSVG, waypointSVG };
})();
