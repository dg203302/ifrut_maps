<p align="center">
  <a href="https://ifrutmaps.netlify.app/">
    <img src="docs/banner.svg" alt="iFrut GPS: a car GPS styled like a video game minimap" width="100%">
  </a>
</p>

<p align="center">
  <a href="https://ifrutmaps.netlify.app/"><img src="https://img.shields.io/badge/%E2%96%B6_Open_the_app-ifrutmaps.netlify.app-f2559f?style=for-the-badge" alt="Open the app: ifrutmaps.netlify.app"></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/MapLibre_GL_JS-5.24-f2559f?style=flat-square" alt="MapLibre GL JS 5.24">
  <img src="https://img.shields.io/badge/data-OpenStreetMap-7ebc6f?style=flat-square" alt="OpenStreetMap data">
  <img src="https://img.shields.io/badge/no_build-HTML_%2B_CSS_%2B_JS-555?style=flat-square" alt="No build step: HTML, CSS and JS">
</p>

**iFrut GPS** is a web GPS for driving that looks like an open-world game minimap: the camera
hugs the street, roads are wide and flat, the route is a pink guide line, and the rounded frame
keeps the distance, north and destination pinned to its edge. The zoom moves in and out on its
own with your speed, combining the phone's **GPS** and **accelerometer**.

It runs in the browser, with nothing to install.

**👉 Try it: [ifrutmaps.netlify.app](https://ifrutmaps.netlify.app/)**

## Screenshots

<p align="center">
  <img src="docs/screenshots/turn.jpg" alt="Minimap with a turn card" width="19%">
  <img src="docs/screenshots/road.jpg" alt="Guide line while driving at 68 km/h" width="19%">
  <img src="docs/screenshots/night.jpg" alt="Night palette" width="19%">
  <img src="docs/screenshots/menu.jpg" alt="Pause menu" width="19%">
  <img src="docs/screenshots/full-map.jpg" alt="Full map" width="19%">
</p>
<p align="center"><sub>Turn · On the road · At night · Pause menu · Full map</sub></p>

## Features

- **Street-level minimap.** The camera sits very close and tilted, heading up, with the arrow low
  on the screen so you can see what's ahead.
- **Speed-based zoom.** Stopped, you see the corner; at 120 km/h you see several blocks ahead.
- **Game-style guide line.** A flat pink band with rounded corners that starts just in front of the
  arrow and shrinks as you drive.
- **Turn-by-turn directions.** A card at the top shows the next maneuver and its distance. If you
  leave the route, it reroutes on its own.
- **Edge indicators.** North, the destination and your far-away markers stay pinned to the frame,
  pointing to where they are.
- **Day and night palettes.** Light gray by day and dark purple at night (switches automatically
  between 7 pm and 7 am).
- **Pause menu.** Blurred map in the background, a side bar and options on the right.
- **Full map.** A top-down view with the whole route: tap a place or an icon to drive there.
- **Your own markers.** Right-click or long-press to save a place with an icon.
- **Demo mode.** Simulates a car driving a real route, with fake GPS and accelerometer data, so you
  can try everything from a computer.

## Using it on your phone

Open **[ifrutmaps.netlify.app](https://ifrutmaps.netlify.app/)** on your phone and allow location
access. The GPS starts right away.

On iPhone, Safari also asks for motion sensor access on your first tap on the screen. Keep the
phone fixed in a mount: the accelerometer learns which way is "forward" and doesn't work well if the
phone moves around.

> Don't handle your phone while driving.

## How to use it

| Action | How |
| --- | --- |
| Open the menu | **☰** button at the top right (or **Esc** on a computer) |
| Pick a destination | **☰ → Map**, then tap a place or an icon |
| Clear the route | **☰ → Navigation → Clear route** |
| Demo mode | **☰ → Navigation → Demo mode** |
| 3D / 2D view, orientation, sensor data | **☰ → Settings** |
| Save a marker | Right-click or long-press on the map |
| Follow you again | If you drag the map it stops following you: tap **Recenter** |

## How the speed-based zoom works

1. The base speed comes from the **GPS**: accurate, but only once per second.
2. The **accelerometer** learns by itself which of its axes points forward, by comparing its
   readings with the GPS speed changes. It doesn't matter how the phone is mounted.
3. Once the axis is learned, it integrates acceleration between GPS fixes, so the zoom starts
   changing as soon as you speed up or brake, without waiting for the next second.
4. Every new GPS fix corrects the error the accelerometer builds up.

The camera interpolates zoom and pitch from speed curves (`CAMERA` in `js/gps.js`) and smooths the
changes every frame.

## Project structure

```
index.html          the app
css/gps.css         UI: frame, turn card, pause menu, full map
js/gps.js           camera, routing, directions, menu and HUD
js/gps-style.js     map style (day and night palettes, roads, guide line, destination)
js/sensors.js       GPS + accelerometer fusion, geo math and the demo-mode simulator
js/icons.js         original SVG icons for places and markers
imagen.html         first prototype, on a fixed map image
docs/               banner and screenshots for this README
```

## Services

| What for | Service | Notes |
| --- | --- | --- |
| Map tiles | [OpenFreeMap](https://openfreemap.org) with [OpenStreetMap](https://www.openstreetmap.org/copyright) data | Free vector tiles |
| Routing | [OSRM](https://project-osrm.org) demo server | Meant for light use; a serious deployment needs its own server |
| Map rendering | [MapLibre GL JS](https://maplibre.org) | Loaded from unpkg |
| Hosting | [Netlify](https://www.netlify.com) | https, required for GPS and motion sensors |

## Credits

Made by **Diego García** · [diegogarcia-dev.com.ar](https://www.diegogarcia-dev.com.ar)

A personal fan project, inspired by the look of open-world game minimaps. It is not affiliated
with or endorsed by any game studio, and it uses no logos, names or artwork from any game: the
icons and design are original.
