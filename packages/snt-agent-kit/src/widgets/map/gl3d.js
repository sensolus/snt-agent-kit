/**
 * gl3d — the pure Mapbox GL engine behind <SntMap>'s 3D mode.
 * ============================================================================
 * Ported from the Sensolus platform's 3D asset map (stickntrack-react
 * src/cleanup/containers/AssetMap/Gl3dMapView.tsx). Keep the two in step.
 *
 * In 3D, SntMap lays a plain mapboxgl.Map over its Leaflet map: no Leaflet and
 * no mapbox-gl-leaflet glue, so the camera is free to pitch, rotate and zoom
 * smoothly. The camera tilts with zoom (pitchForZoom), buildings are extruded
 * from the streets-v8 heights and the globe gets an atmosphere at low zoom.
 *
 * Layers draw their own GL counterpart when useSntMap().glMap is set — see the
 * helpers below, used by SntGeozoneLayer, SntMarkerClusterLayer /
 * SntDeviceLayer and SntSiteMapLayer. Pins and clusters are DOM markers built
 * from the same Leaflet icons as the 2D map, so they look identical in both.
 * ============================================================================
 */
import mapboxgl from 'mapbox-gl'
import 'mapbox-gl/dist/mapbox-gl.css'
import { SntColors } from '../SntColors'
import { applySntBasemapTints, getSntStreetStyle } from './vectorBasemap'
import {
  NAME_BADGE_MIN_ZOOM,
  geozoneClusterIcon,
  geozoneNameLabel,
  geozonePinIcon,
  severityOfRank,
  severityRank,
} from './assetPin'
import { zonePlaces } from './mapUtils'

// a cluster is rebuilt when its count, moving share or highest alarm changes
const clusterSig = (p) => `${p.point_count}:${p.moving ?? 0}:${p.maxSev ?? 0}`

/** Layer ids layers insert their own layers before, bottom to top. */
export const GL_SLOT_SITE_MAPS = 'snt-slot-site-maps'
export const GL_SLOT_GEOZONES = 'snt-slot-geozones'
export const GL_SATELLITE_LAYER = 'snt-satellite'

/** GL zoom = Leaflet zoom - 1 (512px GL tiles vs Leaflet's 256px). */
export const leafletToGlZoom = (z) => Math.max(z - 1, 0)
export const glToLeafletZoom = (z) => z + 1

// Tilt the camera out as the user zooms away: 55° is right at street level,
// but at globe scale a pitched camera pushes the planet into the bottom half
// of the viewport. Straight-on by zoom 0.
export const pitchForZoom = (z) => (z >= 6 ? 55 : Math.max(0, (z / 6) * 55))

/**
 * Frame bounds without flattening the camera. fitBounds() resets pitch and
 * bearing to 0 (a Mapbox gotcha), so the tilted view would flip to top-down
 * mid-animation; cameraForBounds keeps the current tilt instead.
 */
export function easeToBounds(glMap, bounds, { padding = 40, maxZoom = 18, duration = 800 } = {}) {
  const cam = glMap.cameraForBounds(bounds, {
    padding,
    maxZoom,
    bearing: glMap.getBearing(),
    pitch: glMap.getPitch(),
  })
  if (!cam) return
  const zoom = cam.zoom ?? glMap.getZoom()
  glMap.easeTo({ center: cam.center, zoom, pitch: pitchForZoom(zoom), duration })
}

/** Run a GL teardown step that may meet an already removed map or style. */
export function glSafe(fn) {
  try {
    fn()
  } catch {
    // the map (or its style) is already gone: nothing left to undo
  }
}

let glIdSeq = 0
/** A unique id prefix for the sources and layers of one layer instance. */
export const nextGlId = (kind) => `snt-${kind}-${++glIdSeq}`

/**
 * Build the 3D map. Throws "Failed to initialize WebGL." when the browser has
 * no WebGL2 context left — the caller drops back to 2D.
 *
 * onStyleLoad(glMap) fires after the Sensolus additions are in place.
 */
export function createGl3dMap({
  container,
  mapboxKey,
  styleKey,
  center,
  zoom,
  pitch,
  bearing = 0,
  onStyleLoad,
}) {
  const style = getSntStreetStyle(styleKey)
  const glMap = new mapboxgl.Map({
    container,
    accessToken: mapboxKey,
    style: style.glStyle,
    center,
    zoom,
    pitch: pitch ?? pitchForZoom(zoom),
    bearing,
    maxZoom: 21,
    antialias: true,
    // Bottom-right with a compact attribution: bottom-left holds the Layers chip.
    logoPosition: 'bottom-right',
    attributionControl: false,
  })
  glMap.addControl(new mapboxgl.AttributionControl({ compact: true }), 'bottom-right')

  // setPitch is a camera jump: mid-ease it cancels the animation, so only
  // adjust when nothing is easing. Programmatic eases carry their own pitch.
  const applyPitchForZoom = () => {
    const target = pitchForZoom(glMap.getZoom())
    if (Math.abs(glMap.getPitch() - target) > 1) glMap.setPitch(target)
  }
  glMap.on('zoom', () => {
    if (!glMap.isEasing()) applyPitchForZoom()
  })
  glMap.on('zoomend', applyPitchForZoom)

  glMap.on('style.load', () => {
    applySntBasemapTints(glMap, style.theme)

    // Globe atmosphere: a night sky with a glowing halo instead of a white void.
    glMap.setFog({
      color: 'rgb(186, 210, 235)',
      'high-color': 'rgb(36, 92, 223)',
      'horizon-blend': 0.02,
      'space-color': 'rgb(11, 11, 25)',
      'star-intensity': 0.6,
    })

    // Satellite imagery, hidden until the basemap toggle picks it. Above the
    // vector basemap, below everything Sensolus draws.
    glMap.addSource(GL_SATELLITE_LAYER, {
      type: 'raster',
      url: 'mapbox://mapbox.satellite',
      tileSize: 256,
    })
    glMap.addLayer({
      id: GL_SATELLITE_LAYER,
      type: 'raster',
      source: GL_SATELLITE_LAYER,
      layout: { visibility: 'none' },
    })

    // Empty slots that fix the stacking of what layers add later:
    // satellite < site maps < geozones < 3D buildings.
    for (const id of [GL_SLOT_SITE_MAPS, GL_SLOT_GEOZONES]) {
      glMap.addLayer({ id, type: 'background', layout: { visibility: 'none' } })
    }

    // 3D buildings from the streets-v8 building heights.
    if (glMap.getSource('composite')) {
      glMap.addLayer({
        id: 'snt-3d-buildings',
        source: 'composite',
        'source-layer': 'building',
        filter: ['==', ['get', 'extrude'], 'true'],
        type: 'fill-extrusion',
        minzoom: 14,
        paint: {
          'fill-extrusion-color': SntColors.greyLight,
          'fill-extrusion-height': ['get', 'height'],
          'fill-extrusion-base': ['get', 'min_height'],
          'fill-extrusion-opacity': 0.85,
        },
      })
    }

    onStyleLoad?.(glMap)
  })

  return glMap
}

/** Show or hide the satellite imagery of a 3D map. */
export function setGlSatelliteVisible(glMap, visible) {
  if (!glMap.getLayer(GL_SATELLITE_LAYER)) return
  glMap.setLayoutProperty(GL_SATELLITE_LAYER, 'visibility', visible ? 'visible' : 'none')
}

/** An existing slot to insert before, or undefined (= on top). */
export const glSlot = (glMap, slot) => (glMap.getLayer(slot) ? slot : undefined)

// Per-anchor popup offsets, so Mapbox's dynamic anchoring clears the marker on
// whichever side it picks. up/down/side = clearance above / below / beside.
export const popupOffsets = (up, down, side) => ({
  bottom: [0, -up],
  top: [0, down],
  left: [side, 0],
  right: [-side, 0],
  'bottom-left': [side * 0.7, -up * 0.9],
  'bottom-right': [-side * 0.7, -up * 0.9],
  'top-left': [side * 0.7, down],
  'top-right': [-side * 0.7, down],
  center: [0, 0],
})

/**
 * A geodesic ring approximating a circle, as [lng, lat] pairs closing on the
 * first point.
 */
export function circleToRing(lat, lng, radiusM, steps = 64) {
  const ring = []
  const earth = 6378137
  const dLat = (radiusM / earth) * (180 / Math.PI)
  const dLng = dLat / Math.cos((lat * Math.PI) / 180)
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * 2 * Math.PI
    ring.push([lng + dLng * Math.cos(t), lat + dLat * Math.sin(t)])
  }
  return ring
}

// A source with no style layer never loads its tiles, so querySourceFeatures
// would stay empty. This invisible layer anchors it into the render pipeline.
function addAnchorLayer(glMap, id, source) {
  glMap.addLayer({
    id,
    type: 'circle',
    source,
    paint: { 'circle-radius': 2, 'circle-opacity': 0 },
  })
}

/**
 * Reconcile DOM markers against a clustered GeoJSON source — the Mapbox HTML
 * cluster pattern. Each feature is keyed by cluster_id / index; an unchanged
 * key REUSES its marker (so the one under the cursor is never torn down), a
 * cluster whose signature changed is rebuilt, and markers missing from the
 * query are removed. Runs on 'render': once a zoom ends and Mapbox drops the
 * retained tiles of the previous zoom, their stale clusters stop showing up
 * here and the next frame removes them. isSourceLoaded skips partial frames.
 */
function reconcileMarkers(glMap, sourceId, prev, buildPin, buildCluster) {
  if (!glMap.getSource(sourceId) || !glMap.isSourceLoaded(sourceId)) return prev
  const next = {}
  for (const feature of glMap.querySourceFeatures(sourceId)) {
    const p = feature.properties
    const key = p.cluster ? `c${p.cluster_id}` : `p${p.i}`
    if (next[key]) continue // the same feature on two tiles
    let entry = prev[key]
    if (entry && p.cluster && entry.sig !== clusterSig(p)) {
      entry.remove()
      entry = undefined
    }
    next[key] = entry || (p.cluster ? buildCluster(feature) : buildPin(feature))
  }
  for (const key of Object.keys(prev)) {
    if (!next[key]) prev[key].remove()
  }
  return next
}

/** A Leaflet icon's DOM element, placed on its point by its own iconAnchor margins. */
function iconMarker(glMap, icon, lngLat, interactive) {
  const el = icon.createIcon()
  if (interactive) {
    // leaflet.css leaves .leaflet-marker-icon click-through unless interactive
    el.classList.add('leaflet-interactive')
    el.style.cursor = 'pointer'
  }
  const marker = new mapboxgl.Marker({ element: el, anchor: 'top-left' })
    .setLngLat(lngLat)
    .addTo(glMap)
  return { el, marker }
}

const toPoint = (p, fallback) => {
  if (!p) return fallback
  if (Array.isArray(p)) return { x: p[0], y: p[1] }
  return { x: p.x, y: p.y }
}

/**
 * Draw a point layer — the GL side of SntMarkerClusterLayer / SntDeviceLayer.
 * Same inputs as the Leaflet layer: Leaflet icons for pins and clusters, an
 * HTML popup on click, an optional permanent label. Returns the teardown.
 */
export function addGlPointLayer(glMap, {
  items,
  getPosition,
  getMarkerIcon,
  renderPopup,
  renderTooltip,
  tooltipOffset = [0, -32],
  getClusterIcon,
  getClusterSummary,
  cluster = true,
  clusterRadius = 40,
}) {
  const id = nextGlId('points')
  const features = []
  items.forEach((item, i) => {
    const pos = getPosition(item)
    if (!pos || pos[0] == null || pos[1] == null) return
    // m / s: what the item adds to its cluster's ring (moving) and badge (severity rank)
    const summary = getClusterSummary?.(item) || {}
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [pos[1], pos[0]] },
      properties: { i, m: summary.moving ? 1 : 0, s: severityRank(summary.alertSeverity) },
    })
  })
  if (!features.length) return () => {}

  glMap.addSource(id, {
    type: 'geojson',
    data: { type: 'FeatureCollection', features },
    cluster: cluster && Boolean(getClusterIcon),
    clusterMaxZoom: 17,
    clusterRadius,
    clusterProperties: {
      moving: ['+', ['get', 'm']],
      maxSev: ['max', ['get', 's']],
    },
  })
  addAnchorLayer(glMap, `${id}-anchor`, id)

  const popup = renderPopup
    ? new mapboxgl.Popup({ closeButton: true, closeOnClick: true, maxWidth: '340px' })
    : null

  const buildPin = (feature) => {
    const item = items[feature.properties.i]
    const lngLat = feature.geometry.coordinates
    const icon = getMarkerIcon(item)
    const { el, marker } = iconMarker(glMap, icon, lngLat, Boolean(popup))

    let label = null
    if (renderTooltip) {
      const labelEl = document.createElement('div')
      // The 2D label's classes, so the theme styles it the same.
      labelEl.className = 'leaflet-tooltip leaflet-tooltip-top snt-device-label'
      labelEl.innerHTML = renderTooltip(item)
      label = new mapboxgl.Marker({ element: labelEl, anchor: 'bottom', offset: tooltipOffset })
        .setLngLat(lngLat)
        .addTo(glMap)
    }

    if (popup) {
      el.addEventListener('click', (ev) => {
        // Keep the click from reaching the map, which would close the popup again.
        ev.stopPropagation()
        const content = renderPopup(item)
        if (content instanceof Node) popup.setDOMContent(content)
        else popup.setHTML(String(content ?? ''))
        const o = icon.options || {}
        const size = toPoint(o.iconSize, { x: 24, y: 24 })
        const anchor = toPoint(o.iconAnchor, { x: size.x / 2, y: size.y / 2 })
        const up = -toPoint(o.popupAnchor, { x: 0, y: -anchor.y }).y
        popup
          .setOffset(popupOffsets(up, size.y - anchor.y, size.x / 2))
          .setLngLat(lngLat)
          .addTo(glMap)
      })
    }

    return {
      remove() {
        marker.remove()
        label?.remove()
      },
    }
  }

  const buildCluster = (feature) => {
    const p = feature.properties
    const summary = getClusterSummary
      ? { moving: p.moving, alertSeverity: severityOfRank(p.maxSev) }
      : undefined
    const { el, marker } = iconMarker(glMap, getClusterIcon(p.point_count, summary), feature.geometry.coordinates, true)

    // The members' bounds, read now: a cluster_id is only valid at the zoom it
    // was built for, so the click may not query the index any more.
    let bounds = null
    const source = glMap.getSource(id)
    source?.getClusterLeaves(p.cluster_id, p.point_count, 0, (err, leaves) => {
      if (err || !leaves?.length) return
      bounds = new mapboxgl.LngLatBounds()
      leaves.forEach((leaf) => bounds.extend(leaf.geometry.coordinates))
    })

    // A click frames the members, as the 2D cluster does.
    el.addEventListener('click', (ev) => {
      ev.stopPropagation()
      if (bounds) {
        easeToBounds(glMap, bounds, { padding: 40, maxZoom: 18, duration: 800 })
        return
      }
      source?.getClusterExpansionZoom(p.cluster_id, (err, zoom) => {
        if (err || zoom == null) return
        glMap.easeTo({ center: feature.geometry.coordinates, zoom, pitch: pitchForZoom(zoom), duration: 800 })
      })
    })

    return { sig: clusterSig(p), remove: () => marker.remove() }
  }

  let entries = {}
  const update = () => {
    entries = reconcileMarkers(glMap, id, entries, buildPin, buildCluster)
  }
  glMap.on('render', update)
  update()

  return () => {
    glSafe(() => glMap.off('render', update))
    Object.values(entries).forEach((entry) => entry.remove())
    entries = {}
    popup?.remove()
    glSafe(() => glMap.removeLayer(`${id}-anchor`))
    glSafe(() => glMap.removeSource(id))
  }
}

/**
 * Draw geozones — the GL side of SntGeozoneLayer: fill + outline in each
 * zone's own colours, a tooltip naming every zone under the cursor, and with
 * `pins` each zone's pin (clustered), giving way to its name badge close in.
 * Zones with hideOnMap are left out. Returns the teardown.
 */
export function addGlGeozones(glMap, geozones, { pins = false } = {}) {
  const id = nextGlId('geozones')
  const features = []
  // Largest first, so smaller zones draw on top — as in 2D.
  const sorted = [...geozones].sort((a, b) => (a.surface > b.surface ? -1 : 1))
  for (const gz of sorted) {
    if (gz.hideOnMap) continue
    let ring = null
    if (gz.circleGeozone?.point) {
      ring = circleToRing(gz.circleGeozone.point.x, gz.circleGeozone.point.y, gz.circleGeozone.radius)
    } else if (gz.coordinates?.length) {
      ring = gz.coordinates.map((c) => [c.y, c.x])
      ring.push(ring[0])
    }
    if (!ring) continue
    features.push({
      type: 'Feature',
      geometry: { type: 'Polygon', coordinates: [ring] },
      properties: {
        name: gz.name || '',
        fill: gz.contentColor || '#A0C3D8',
        line: gz.borderColor || '#0071A1',
      },
    })
  }
  if (!features.length) return () => {}

  const before = glSlot(glMap, GL_SLOT_GEOZONES)
  glMap.addSource(id, { type: 'geojson', data: { type: 'FeatureCollection', features } })
  glMap.addLayer({
    id: `${id}-fill`,
    type: 'fill',
    source: id,
    paint: { 'fill-color': ['get', 'fill'], 'fill-opacity': 0.4 },
  }, before)
  glMap.addLayer({
    id: `${id}-line`,
    type: 'line',
    source: id,
    paint: { 'line-color': ['get', 'line'], 'line-width': 1 },
  }, before)

  // The 2D sticky tooltip, with the same Leaflet classes.
  const tipEl = document.createElement('div')
  tipEl.className = 'leaflet-tooltip leaflet-tooltip-right'
  const tip = new mapboxgl.Marker({ element: tipEl, anchor: 'left', offset: [0, -4] })
  let tipShown = false
  const onMove = (e) => {
    const names = [...new Set(
      glMap.queryRenderedFeatures(e.point, { layers: [`${id}-fill`] }).map((f) => f.properties.name),
    )]
    if (!names.length) return
    tipEl.replaceChildren(...names.map((name) => {
      const line = document.createElement('div')
      line.textContent = name
      return line
    }))
    tip.setLngLat(e.lngLat)
    if (!tipShown) {
      tip.addTo(glMap)
      tipShown = true
    }
  }
  const onLeave = () => {
    tip.remove()
    tipShown = false
  }
  glMap.on('mousemove', `${id}-fill`, onMove)
  glMap.on('mouseleave', `${id}-fill`, onLeave)

  const removePins = pins ? addGlGeozonePins(glMap, geozones, id) : () => {}

  return () => {
    removePins()
    tip.remove()
    glSafe(() => glMap.off('mousemove', `${id}-fill`, onMove))
    glSafe(() => glMap.off('mouseleave', `${id}-fill`, onLeave))
    glSafe(() => glMap.removeLayer(`${id}-line`))
    glSafe(() => glMap.removeLayer(`${id}-fill`))
    glSafe(() => glMap.removeSource(id))
  }
}

/**
 * Draw site maps — the GL side of SntSiteMapLayer. Each plan is
 * { url, corners: [tl, tr, br, bl] as [lng, lat], opacity }.
 *
 * A GL image source loads the image with CORS: a plan whose server sends no
 * Access-Control-Allow-Origin (and is not same-origin) stays out of the 3D
 * view. Returns the teardown.
 */
export function addGlSiteMaps(glMap, plans) {
  const ids = []
  const before = glSlot(glMap, GL_SLOT_SITE_MAPS)
  for (const plan of plans) {
    const id = nextGlId('site-map')
    glMap.addSource(id, { type: 'image', url: plan.url, coordinates: plan.corners })
    glMap.addLayer({
      id,
      type: 'raster',
      source: id,
      paint: { 'raster-opacity': plan.opacity ?? 1, 'raster-fade-duration': 0 },
    }, before)
    ids.push(id)
  }
  return () => {
    for (const id of ids) {
      glSafe(() => glMap.removeLayer(id))
      glSafe(() => glMap.removeSource(id))
    }
  }
}

// GL zoom from which the zones show their name badge instead of their pin
const GL_BADGE_ZOOM = NAME_BADGE_MIN_ZOOM - 1

// The zones' pins on a clustered source: below the badge zoom the pin (a click
// frames the zone), from it on the name badge; clusters are the green hexagons.
function addGlGeozonePins(glMap, geozones, id) {
  const places = zonePlaces(geozones)
  if (!places.length) return () => {}
  const sourceId = `${id}-pins`
  glMap.addSource(sourceId, {
    type: 'geojson',
    data: {
      type: 'FeatureCollection',
      features: places.map((place, i) => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [place.center.lng, place.center.lat] },
        properties: { i },
      })),
    },
    cluster: true,
    // no clusters from the badge zoom on: every zone has its badge
    clusterMaxZoom: GL_BADGE_ZOOM - 1,
    clusterRadius: 60,
  })
  addAnchorLayer(glMap, `${sourceId}-anchor`, sourceId)

  const buildPin = (feature) => {
    const place = places[feature.properties.i]
    const lngLat = feature.geometry.coordinates
    if (glMap.getZoom() >= GL_BADGE_ZOOM) {
      const el = document.createElement('div')
      el.className = 'geozone-name-badge'
      el.appendChild(geozoneNameLabel(place.name, place.color))
      const marker = new mapboxgl.Marker({ element: el, anchor: 'top-left' }).setLngLat(lngLat).addTo(glMap)
      return { badge: true, remove: () => marker.remove() }
    }
    const icon = geozonePinIcon({ id: place.id, name: place.name, iconUrl: place.iconUrl })
    const { el, marker } = iconMarker(glMap, icon, lngLat, true)
    el.addEventListener('click', (ev) => {
      ev.stopPropagation()
      const b = place.bounds
      easeToBounds(glMap, new mapboxgl.LngLatBounds([b.getWest(), b.getSouth()], [b.getEast(), b.getNorth()]), {
        padding: 80, maxZoom: 18, duration: 800,
      })
    })
    return { badge: false, remove: () => marker.remove() }
  }

  const buildCluster = (feature) => {
    const p = feature.properties
    const { el, marker } = iconMarker(glMap, geozoneClusterIcon(p.point_count), feature.geometry.coordinates, true)
    el.addEventListener('click', (ev) => {
      ev.stopPropagation()
      glMap.getSource(sourceId)?.getClusterExpansionZoom(p.cluster_id, (err, zoom) => {
        if (err || zoom == null) return
        glMap.easeTo({ center: feature.geometry.coordinates, zoom, pitch: pitchForZoom(zoom), duration: 800 })
      })
    })
    return { sig: clusterSig(p), remove: () => marker.remove() }
  }

  let entries = {}
  const update = () => {
    // crossing the badge zoom rebuilds pins as badges and back
    const badge = glMap.getZoom() >= GL_BADGE_ZOOM
    for (const [key, entry] of Object.entries(entries)) {
      if (!key.startsWith('c') && entry.badge !== badge) {
        entry.remove()
        delete entries[key]
      }
    }
    entries = reconcileMarkers(glMap, sourceId, entries, buildPin, buildCluster)
  }
  glMap.on('render', update)
  update()

  return () => {
    glSafe(() => glMap.off('render', update))
    Object.values(entries).forEach((entry) => entry.remove())
    entries = {}
    glSafe(() => glMap.removeLayer(`${sourceId}-anchor`))
    glSafe(() => glMap.removeSource(sourceId))
  }
}
