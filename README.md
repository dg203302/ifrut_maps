<p align="center">
  <img src="docs/banner.svg" alt="iFrut GPS: GPS para el auto con estilo de minimapa de videojuego" width="100%">
</p>

<p align="center">
  <img src="https://img.shields.io/badge/MapLibre_GL_JS-5.24-f2559f?style=flat-square" alt="MapLibre GL JS 5.24">
  <img src="https://img.shields.io/badge/datos-OpenStreetMap-7ebc6f?style=flat-square" alt="Datos de OpenStreetMap">
  <img src="https://img.shields.io/badge/sin_build-HTML_%2B_CSS_%2B_JS-555?style=flat-square" alt="Sin build: HTML, CSS y JS">
</p>

**iFrut GPS** es un GPS web para usar en el auto que se ve como el minimapa de un juego de mundo abierto:
cámara pegada a la calle, calles anchas y planas, línea guía rosa y el marco redondeado con la
distancia, el norte y el destino pegados al borde. El zoom se acerca y se aleja solo según la
velocidad, combinando el **GPS** y el **acelerómetro** del teléfono.

Funciona en el navegador, sin instalar nada y sin paso de compilación.

## Capturas

<p align="center">
  <img src="docs/capturas/giro.jpg" alt="Minimapa con cartel de giro" width="19%">
  <img src="docs/capturas/ruta.jpg" alt="Línea guía en ruta a 78 km/h" width="19%">
  <img src="docs/capturas/noche.jpg" alt="Paleta de noche" width="19%">
  <img src="docs/capturas/menu.jpg" alt="Menú de pausa" width="19%">
  <img src="docs/capturas/mapa.jpg" alt="Mapa completo" width="19%">
</p>
<p align="center"><sub>Giro · En ruta · De noche · Menú de pausa · Mapa completo</sub></p>

## Qué hace

- **Minimapa a nivel de calle.** La cámara va muy cerca y bien inclinada, con el rumbo hacia arriba
  y la flecha en la parte baja de la pantalla, para ver lo que viene.
- **Zoom según la velocidad.** Parado se ve la esquina; a 120 km/h se ve varias cuadras adelante.
- **Línea guía como en el juego.** Una banda rosa lisa con curvas redondeadas, que empieza justo
  delante de la flecha y se va consumiendo a medida que avanzás.
- **Indicaciones paso a paso.** Cartel arriba con la próxima maniobra y su distancia, en español.
  Si te salís de la ruta, la recalcula sola.
- **Indicadores en el borde.** El norte, el destino y tus marcadores lejanos quedan pegados al marco,
  apuntando hacia donde están.
- **Paleta de día y de noche.** Gris claro de día y violeta oscuro de noche (cambia sola entre las
  19 y las 7 h).
- **Menú de pausa.** Con el mapa de fondo difuminado, barra lateral y opciones a la derecha.
- **Mapa completo.** Vista desde arriba con la ruta entera: tocás un lugar o un icono y te lleva ahí.
- **Marcadores propios.** Clic derecho o mantener apretado para guardar un lugar con su icono.
- **Modo demo.** Simula un auto recorriendo una ruta real, con GPS y acelerómetro falsos, para
  probar todo desde la compu.

## Probarlo

### En la compu

Hace falta cualquier servidor estático. Con Python:

```powershell
python -m http.server 5173
```

Abrí http://localhost:5173. El GPS arranca solo; si el navegador no da permiso de ubicación,
queda el mapa para explorar. Para verlo en movimiento: **☰ → Navegación → Modo demo**.

### En el teléfono

Los navegadores solo dejan usar el GPS y el acelerómetro en páginas **https**, así que hay que
publicarlo. La forma más simple es GitHub Pages:

1. Subí el repositorio a GitHub.
2. En **Settings → Pages**, elegí **Deploy from a branch**, la rama `main` y la carpeta `/ (root)`.
3. Abrí la dirección que te da GitHub desde el teléfono y dale permiso de ubicación.

En iPhone, Safari pide además permiso para el sensor de movimiento al primer toque en la pantalla.
Conviene poner el teléfono fijo en un soporte: el acelerómetro aprende cuál es "adelante" y no
funciona bien si el teléfono se mueve.

> No manipules el teléfono mientras manejás.

## Cómo se usa

| Acción | Cómo |
| --- | --- |
| Abrir el menú | Botón **☰** arriba a la derecha (o **Esc** en la compu) |
| Elegir destino | **☰ → Mapa** y tocar un lugar o un icono |
| Quitar la ruta | **☰ → Navegación → Quitar ruta** |
| Modo demo | **☰ → Navegación → Modo demo** |
| Vista 3D / 2D, orientación, datos de sensores | **☰ → Ajustes** |
| Guardar un marcador | Clic derecho o mantener apretado sobre el mapa |
| Volver a seguirte | Si movés el mapa con el dedo deja de seguirte: tocá **Recentrar** |

## Cómo funciona el zoom por velocidad

1. La velocidad base es la del **GPS**: precisa, pero llega una vez por segundo.
2. El **acelerómetro** aprende solo cuál de sus ejes apunta hacia adelante, comparando sus lecturas
   con los cambios de velocidad del GPS. No importa cómo esté puesto el teléfono.
3. Con el eje aprendido, integra la aceleración entre lecturas del GPS: el zoom empieza a cambiar
   apenas acelerás o frenás, sin esperar al siguiente segundo.
4. Cada lectura nueva del GPS corrige el error que va acumulando el acelerómetro.

La cámara interpola el zoom y la inclinación con curvas por velocidad (en `js/gps.js`, `CAMERA`) y
suaviza los cambios en cada cuadro.

## Estructura

```
index.html          la app
css/gps.css         interfaz: marco, cartel de giro, menú de pausa, mapa completo
js/gps.js           cámara, rutas, indicaciones, menú y HUD
js/gps-style.js     estilo del mapa (paletas de día y noche, calles, línea guía, destino)
js/sensors.js       fusión GPS + acelerómetro, cálculos geográficos y simulador del modo demo
js/icons.js         iconos SVG propios para lugares y marcadores
imagen.html         primera versión, sobre una imagen de mapa fija
docs/               banner y capturas de este README
```

## Servicios que usa

| Para qué | Servicio | Notas |
| --- | --- | --- |
| Mapa | [OpenFreeMap](https://openfreemap.org) con datos de [OpenStreetMap](https://www.openstreetmap.org/copyright) | Mosaicos vectoriales gratis |
| Rutas | Servidor demo de [OSRM](https://project-osrm.org) | Pensado para uso liviano; para algo serio conviene uno propio |
| Dibujo del mapa | [MapLibre GL JS](https://maplibre.org) | Se carga desde unpkg |

## Créditos

Hecho por **Diego García** · [diegogarcia-dev.com.ar](https://www.diegogarcia-dev.com.ar)

Proyecto personal hecho por fan, inspirado en el estilo de los minimapas de los juegos de mundo
abierto. No está afiliado ni respaldado por ningún estudio de videojuegos y no usa logos, nombres
ni arte de ningún juego: los iconos y el diseño son propios.
