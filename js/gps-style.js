/*
 * Map style for OpenStreetMap data (OpenMapTiles schema, served for free by
 * OpenFreeMap). A single theme, the minimap, with two palettes over the same
 * layers: "mini" (light gray, daytime) and "miniNoche" (purple, night), plus
 * "mapa", the dark palette of the expanded map.
 * Switching palettes only changes colors (no need to reload the map).
 */
(function () {
  const PALETTES = {
    mini: {
      land: '#a6a7aa', urban: '#adaeb1', industrial: '#a4a5a8', park: '#9ea79c', wood: '#99a297',
      grass: '#a2a99f', sand: '#bfb8a4', water: '#8199a9', waterEdge: '#90a9b8',
      motorway: '#dcdddf', trunk: '#d7d8da', primary: '#d2d3d5', secondary: '#cbcccf', minor: '#c3c4c7',
      service: '#babbbe', path: '#b5b6b9', rail: '#9b9c9f', runway: '#bebfc2',
      bLow: '#9aa1ad', bMid: '#9ea6b3', bHigh: '#a4acba', bOpacity: 0.7, heightScale: 0.12, roadScale: 2.3, roadBlur: 0, flatBuildings: true, bFlat: '#969eab', hidePaths: true,
      label: '#ffffff', labelDim: '#ffffff', halo: '#555', waterLabel: '#ffffff',
      labels: false,
      routeGlow: '#ff3d9a', routeGlowOpacity: 0.45, routeCasing: '#e8378f', routeLine: '#f2559f', routeCore: '#ffc4e1',
      sky: { 'sky-color': '#c4c5c8', 'horizon-color': '#b9babd', 'fog-color': '#b4b5b8',
        'sky-horizon-blend': 0.8, 'horizon-fog-blend': 0.9, 'fog-ground-blend': 1, 'atmosphere-blend': 0 }
    }
  };

  // Night minimap: dark purple tones with mauve streets (measured from gameplay)
  PALETTES.miniNoche = Object.assign({}, PALETTES.mini, {
    land: '#34314a', urban: '#38354e', industrial: '#33304a', park: '#31354a', wood: '#2f3348', grass: '#33374b',
    sand: '#4a4659', water: '#23233d', waterEdge: '#2d2d4b',
    motorway: '#a59fb4', trunk: '#9f99ae', primary: '#9893a8', secondary: '#8f8aa0', minor: '#878197',
    service: '#77728a', path: '#625e76', rail: '#4e4a63', runway: '#57536c',
    bLow: '#363a57', bMid: '#393e5c', bHigh: '#3e4463', bOpacity: 0.8, bFlat: '#292d47',
    sky: { 'sky-color': '#2a2840', 'horizon-color': '#322f48', 'fog-color': '#2f2c45',
      'sky-horizon-blend': 0.8, 'horizon-fog-blend': 0.9, 'fog-ground-blend': 1, 'atmosphere-blend': 0 }
  });

  // Expanded (pause) map: always dark, charcoal land, deep navy water and gray
  // streets, like the game's full map. Used whatever the time of day.
  PALETTES.mapa = Object.assign({}, PALETTES.mini, {
    land: '#1b1e24', urban: '#20232a', industrial: '#1e2127', park: '#1c2621', wood: '#1a241f', grass: '#1e2823',
    sand: '#2c2b27', water: '#0e1726', waterEdge: '#17243a',
    motorway: '#767c87', trunk: '#6c727d', primary: '#636974', secondary: '#575d67', minor: '#4a4f58',
    service: '#3d4149', path: '#33373e', rail: '#30343b', runway: '#3a3e46',
    bLow: '#262a32', bMid: '#2a2e37', bHigh: '#2f343e', bOpacity: 0.85, bFlat: '#24282f',
    sky: { 'sky-color': '#15171c', 'horizon-color': '#1b1e24', 'fog-color': '#1b1e24',
      'sky-horizon-blend': 0.8, 'horizon-fog-blend': 0.9, 'fog-ground-blend': 1, 'atmosphere-blend': 0 }
  });

  const is = (prop, vals) => ['match', ['get', prop], vals, true, false];
  const notTunnel = ['!=', ['get', 'brunnel'], 'tunnel'];
  let RS = 1; // road width scale for the current theme
  let IS = 1; // icon size scale (settings: small / normal / large)
  let RB = 0; // road edge blur
  // 3D buildings option (settings menu): extrudes buildings at near their real height
  let B3D = false;
  const B3D_HEIGHT = 0.8;
  // After the last stop it keeps doubling per level (true size) up to z22, so roads
  // don't look thin at the minimap's very close zoom.
  const width = (stops) => {
    const s = stops.map(([z, w]) => [z, w * RS]);
    const [lz, lw] = s[s.length - 1];
    if (lz < 22) s.push([22, lw * Math.pow(2, 22 - lz)]);
    return ['interpolate', ['exponential', 1.6], ['zoom'], ...s.flat()];
  };
  const vis = (on) => (on ? 'visible' : 'none');

  // Ramps and links (ramp = 1) are narrower than the main road
  const RAMP = ['case', ['==', ['get', 'ramp'], 1], 0.5, 1];

  function road(id, classes, color, stops, minzoom, extra) {
    const wExpr = width(stops);
    // Multiply each interpolation output by the ramp factor
    for (let i = 4; i < wExpr.length; i += 2) wExpr[i] = ['*', wExpr[i], RAMP];
    return {
      id, type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: minzoom || 0,
      // Tunnels are included so roads don't break into loose stubs
      filter: is('class', classes),
      // Butt caps: round caps left "blobs" at intersections
      layout: { 'line-cap': 'butt', 'line-join': 'round' },
      paint: Object.assign({ 'line-color': color, 'line-width': wExpr }, extra || {})
    };
  }

  function baseLayers(C) {
    RS = C.roadScale || 1;
    RB = C.roadBlur || 0;
    const flat = !!C.flatBuildings && !B3D;
    const hs = B3D ? B3D_HEIGHT : (C.heightScale || 1);
    return [
      { id: 'bg', type: 'background', paint: { 'background-color': C.land } },

      { id: 'landcover-wood', type: 'fill', source: 'omt', 'source-layer': 'landcover',
        filter: is('class', ['wood', 'forest']), paint: { 'fill-color': C.wood } },
      { id: 'landcover-grass', type: 'fill', source: 'omt', 'source-layer': 'landcover',
        filter: is('class', ['grass', 'farmland', 'wetland']), paint: { 'fill-color': C.grass, 'fill-opacity': 0.7 } },
      { id: 'landcover-sand', type: 'fill', source: 'omt', 'source-layer': 'landcover',
        filter: is('class', ['sand', 'beach']), paint: { 'fill-color': C.sand, 'fill-opacity': 0.8 } },

      { id: 'landuse-urban', type: 'fill', source: 'omt', 'source-layer': 'landuse',
        filter: is('class', ['residential', 'commercial', 'retail', 'neighbourhood', 'suburb', 'quarter']),
        paint: { 'fill-color': C.urban, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 8, 0.4, 13, 1] } },
      { id: 'landuse-industrial', type: 'fill', source: 'omt', 'source-layer': 'landuse',
        filter: is('class', ['industrial', 'railway', 'garages']), paint: { 'fill-color': C.industrial } },
      { id: 'park', type: 'fill', source: 'omt', 'source-layer': 'park', paint: { 'fill-color': C.park } },
      { id: 'landuse-green', type: 'fill', source: 'omt', 'source-layer': 'landuse',
        filter: is('class', ['pitch', 'cemetery', 'stadium', 'playground']), paint: { 'fill-color': C.park } },

      { id: 'water', type: 'fill', source: 'omt', 'source-layer': 'water',
        filter: ['!=', ['get', 'brunnel'], 'tunnel'],
        paint: { 'fill-color': C.water, 'fill-outline-color': C.waterEdge } },
      { id: 'water-edge', type: 'line', source: 'omt', 'source-layer': 'water', minzoom: 11,
        paint: { 'line-color': C.waterEdge, 'line-width': ['interpolate', ['linear'], ['zoom'], 11, 0.5, 17, 3], 'line-blur': 1 } },
      { id: 'waterway', type: 'line', source: 'omt', 'source-layer': 'waterway',
        paint: { 'line-color': C.water, 'line-width': width([[10, 0.5], [18, 8]]) } },

      { id: 'aeroway', type: 'line', source: 'omt', 'source-layer': 'aeroway', minzoom: 11,
        filter: is('class', ['runway', 'taxiway']),
        paint: { 'line-color': C.runway, 'line-width': width([[11, 2], [17, 60]]) } },

      // Flat buildings under the roads (minimap)
      { id: 'building-flat', type: 'fill', source: 'omt', 'source-layer': 'building', minzoom: 14,
        layout: { visibility: vis(flat) },
        paint: { 'fill-color': C.bFlat || C.bLow, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 14, 0, 16, 1] } },

      // Sidewalks and paths: the game minimap doesn't show them
      Object.assign(road('road-path', ['path', 'track'], C.path, [[15, 0.6], [19, 2]], 15, { 'line-dasharray': [2, 2], 'line-opacity': 0.6 }),
        { layout: { 'line-cap': 'butt', 'line-join': 'round', visibility: vis(!C.hidePaths) } }),
      road('road-service', ['service'], C.service, [[14, 0.5], [19, 8]], 14),
      road('road-minor', ['minor'], C.minor, [[12, 0.4], [15, 2.5], [19, 16]], 12),
      road('road-tertiary', ['tertiary'], C.secondary, [[10, 0.4], [15, 3.5], [19, 20]], 10),
      road('road-secondary', ['secondary'], C.secondary, [[9, 0.5], [15, 4], [19, 24]], 9),
      road('road-primary', ['primary'], C.primary, [[7, 0.6], [15, 5], [19, 28]], 7),
      road('road-trunk', ['trunk'], C.trunk, [[5, 0.6], [15, 6], [19, 32]], 5),
      road('road-motorway', ['motorway'], C.motorway, [[4, 0.6], [15, 7], [19, 36]], 4),
      road('rail', ['rail', 'transit'], C.rail, [[12, 0.5], [18, 3]], 12, { 'line-dasharray': [3, 3] }),

      { id: 'building-3d', type: 'fill-extrusion', source: 'omt', 'source-layer': 'building', minzoom: 14,
        layout: { visibility: vis(!flat) },
        paint: {
          'fill-extrusion-color': ['interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 6],
            0, C.bLow, 30, C.bMid, 120, C.bHigh],
          'fill-extrusion-height': ['interpolate', ['linear'], ['zoom'], 14, 0, 15, ['*', hs, ['coalesce', ['get', 'render_height'], 6]]],
          'fill-extrusion-base': ['*', hs, ['coalesce', ['get', 'render_min_height'], 0]],
          'fill-extrusion-opacity': C.bOpacity,
          'fill-extrusion-vertical-gradient': true
        } },

      // Invisible layer to find out which street you're on
      { id: 'road-name-hit', type: 'line', source: 'omt', 'source-layer': 'transportation_name', minzoom: 12,
        paint: { 'line-opacity': 0, 'line-width': 14 } },

      { id: 'water-name', type: 'symbol', source: 'omt', 'source-layer': 'water_name',
        layout: { visibility: vis(C.labels), 'text-field': ['coalesce', ['get', 'name:es'], ['get', 'name']], 'text-font': ['Noto Sans Italic'],
          'text-size': 13, 'text-letter-spacing': 0.15 },
        paint: { 'text-color': C.waterLabel, 'text-halo-color': C.halo, 'text-halo-width': 1 } },

      { id: 'road-label', type: 'symbol', source: 'omt', 'source-layer': 'transportation_name', minzoom: 13,
        layout: {
          visibility: vis(C.labels),
          'symbol-placement': 'line', 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Bold'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 13, 10, 18, 14], 'text-max-angle': 30,
          'text-transform': 'uppercase', 'text-letter-spacing': 0.08
        },
        paint: { 'text-color': C.labelDim, 'text-halo-color': C.halo, 'text-halo-width': 1.5 } },

      { id: 'place-small', type: 'symbol', source: 'omt', 'source-layer': 'place', minzoom: 12,
        filter: is('class', ['suburb', 'neighbourhood', 'quarter']),
        layout: { visibility: vis(C.labels), 'text-field': ['coalesce', ['get', 'name:es'], ['get', 'name']], 'text-font': ['Noto Sans Bold'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 12, 11, 16, 15],
          'text-transform': 'uppercase', 'text-letter-spacing': 0.25, 'text-max-width': 8 },
        paint: { 'text-color': 'rgba(255,255,255,0.7)', 'text-halo-color': C.halo, 'text-halo-width': 2 } },

      { id: 'place-city', type: 'symbol', source: 'omt', 'source-layer': 'place', maxzoom: 14,
        filter: is('class', ['city', 'town', 'village']),
        layout: { visibility: vis(C.labels), 'text-field': ['coalesce', ['get', 'name:es'], ['get', 'name']], 'text-font': ['Noto Sans Bold'],
          'text-size': ['interpolate', ['linear'], ['zoom'], 5, 12, 12, 20],
          'text-transform': 'uppercase', 'text-letter-spacing': 0.2 },
        paint: { 'text-color': C.label, 'text-halo-color': C.halo, 'text-halo-width': 2 } }
    ];
  }

  // Icons show from a fairly wide view; their names only when zoomed in close.
  const POI_ICON_ZOOM = 13;
  const poiSize = () => ['interpolate', ['linear'], ['zoom'], POI_ICON_ZOOM, 0.85 * IS, 16, 1.1 * IS, 18, 1.35 * IS];
  const POI_LABEL_ZOOM = 17;  // whole number: the map lays text out per whole zoom level
  window.IFRUT_LABEL_ZOOM = POI_LABEL_ZOOM;

  /** Name under the icon, empty (so no collisions) below POI_LABEL_ZOOM. */
  function poiLabel(name) {
    return {
      'text-field': ['step', ['zoom'], '', POI_LABEL_ZOOM, name],
      'text-font': ['Noto Sans Bold'],
      'text-size': 12,
      'text-anchor': 'top',
      'text-offset': [0, 2.1],
      'text-max-width': 9,
      'text-optional': true
    };
  }
  const POI_LABEL_PAINT = { 'text-color': '#ffffff', 'text-halo-color': '#15161a', 'text-halo-width': 1.6 };

  /** Layers added after the icons load (route + POIs). */
  function overlayLayers(C) {
        const POI = window.IFRUT_POI_MAP;
    return [
      // Guide line: a single flat band, no casing or glow, scaling with the road
      { id: 'route-line', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': C.routeLine,
          'line-width': ['interpolate', ['exponential', 1.8], ['zoom'], 12, 3, 16, 8, 18, 18, 20, 42, 21, 64, 22, 96] } },
      // Destination: a flat dot on the street, a bit wider than the guide line
      { id: 'dest-dot', type: 'circle', source: 'dest',
        paint: { 'circle-color': C.routeLine, 'circle-stroke-color': '#ffffff',
          'circle-pitch-alignment': 'map', 'circle-pitch-scale': 'map',
          'circle-radius': ['interpolate', ['exponential', 1.8], ['zoom'], 12, 3, 16, 7, 18, 15, 20, 35, 21, 53, 22, 80],
          'circle-stroke-width': ['interpolate', ['exponential', 1.8], ['zoom'], 12, 1.5, 16, 2, 18, 3, 20, 6, 21, 8, 22, 12] } },
      { id: 'poi-icons', type: 'symbol', source: 'omt', 'source-layer': 'poi', minzoom: POI_ICON_ZOOM,
        // Few icons, like in the game: only the most important in each area
        filter: ['all', ['match', ['get', 'class'], Object.keys(POI), true, false], ['<=', ['coalesce', ['get', 'rank'], 99], 12]],
        layout: {
          'icon-image': ['concat', 'blip-', ['match', ['get', 'class'], ...Object.entries(POI).flat(), 'poi']],
          'icon-size': poiSize(),
          'icon-allow-overlap': false,
          'icon-padding': 26 * IS,
          'symbol-sort-key': ['coalesce', ['get', 'rank'], 99],
          ...poiLabel(['coalesce', ['get', 'name:es'], ['get', 'name']])
        },
        paint: POI_LABEL_PAINT },
      { id: 'airport-icons', type: 'symbol', source: 'omt', 'source-layer': 'aerodrome_label', minzoom: 9,
        layout: { 'icon-image': 'blip-aeropuerto', 'icon-size': 1.2 * IS,
          ...poiLabel(['coalesce', ['get', 'name:es'], ['get', 'name']]) },
        paint: POI_LABEL_PAINT }
    ];
  }

  window.IFRUT_THEMES = Object.keys(PALETTES);

  window.IFRUT_STYLE = function (theme) {
    const C = PALETTES[theme] || PALETTES.mini;
    return {
      version: 8,
      name: 'iFrut ' + theme,
      glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
      sources: { omt: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' } },
      sky: C.sky,
      layers: baseLayers(C)
    };
  };

  window.IFRUT_OVERLAY = function (theme) {
    return overlayLayers(PALETTES[theme] || PALETTES.mini);
  };

  /** Switches an already loaded map's colors to the given theme. */
  window.IFRUT_APPLY_THEME = function (map, theme) {
    const C = PALETTES[theme] || PALETTES.mini;
    const layers = baseLayers(C).concat(overlayLayers(C));
    layers.forEach((l) => {
      if (!map.getLayer(l.id)) return;
      Object.entries(l.paint || {}).forEach(([k, v]) => map.setPaintProperty(l.id, k, v));
      Object.entries(l.layout || {}).forEach(([k, v]) => {
        if (k === 'visibility') map.setLayoutProperty(l.id, k, v);
      });
    });
    if (map.setSky) map.setSky(C.sky);
  };

  /** Sets the icon size scale; pass the map to resize the POI icons right away. */
  window.IFRUT_SET_ICON_SCALE = function (scale, map) {
    IS = scale;
    if (!map) return;
    if (map.getLayer('poi-icons')) {
      map.setLayoutProperty('poi-icons', 'icon-size', poiSize());
      map.setLayoutProperty('poi-icons', 'icon-padding', 26 * IS);
    }
    if (map.getLayer('airport-icons')) map.setLayoutProperty('airport-icons', 'icon-size', 1.2 * IS);
  };

  /** Turns 3D buildings on or off; pass the map to restyle it right away. */
  window.IFRUT_SET_BUILDINGS_3D = function (on, map, theme) {
    B3D = !!on;
    if (map) window.IFRUT_APPLY_THEME(map, theme);
  };

  // OpenMapTiles POI class → iFrut icon category
  window.IFRUT_POI_MAP = {
    shop: 'tienda', grocery: 'tienda', convenience: 'tienda', alcohol_shop: 'tienda',
    clothing_store: 'ropa', shoe_shop: 'ropa', jewelry: 'ropa',
    hairdresser: 'peluqueria',
    car: 'garaje',
    fuel: 'gasolinera',
    car_repair: 'taller',
    bank: 'banco',
    hospital: 'hospital',
    police: 'policia',
    restaurant: 'comida', fast_food: 'comida', cafe: 'comida', ice_cream: 'comida',
    bar: 'bar', beer: 'bar',
    beach: 'playa',
    harbor: 'puerto', ferry_terminal: 'puerto',
    attraction: 'poi', museum: 'poi', stadium: 'poi'
  };
})();
