/**
 * SntGeozoneLayer — renders Sensolus geozones inside <SntMap>.
 *
 * Props:
 *   geozones      - explicit list; if omitted, fetches via api.fetchGeozones(orgId)
 *   orgId         - fallback fetch source when `geozones` not provided
 *   visible       - initial visibility (default true); user can toggle via the chip
 *   showSelector  - default true; renders a toggle in the map's layer panel
 *   fitBounds     - default true; map zooms to fit geozones on first render
 *   showPins      - default true; each zone's pin on its centre, as on the
 *                   platform's maps: the shield, white with the geozone green
 *                   as border and glyph, the name under it, clustered in green
 *                   hexagons. A click frames the zone. From zoom 16 on the
 *                   pins give way to the zones' names, in a badge in the
 *                   zone's border colour. A zone's own glyph: `iconUrl`.
 *
 * Geozones with `hideOnMap` are not drawn. In <SntMap>'s 3D view the zones
 * are drawn by the GL map, with the same colours, pins and hover tooltip.
 */
import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import { useSntMap } from './SntMap'
import { useLayerToggle } from './useLayerToggle'
import { useSntUi } from '../../SntUiProvider'
import { escapeHtml, pointInPolygon, zonePlaces } from './mapUtils'
import { addGlGeozones } from './gl3d'
import { NAME_BADGE_MIN_ZOOM, geozoneClusterIcon, geozoneNameLabel, geozonePinIcon } from './assetPin'
import geozonesIcon from '../../assets/map/Geozones-icons.svg'

// The zones' pins: above the zones, below the asset pins (markerPane, 600).
const GEOZONE_PIN_PANE = 'sntGeozonePinPane'
const GEOZONE_PIN_PANE_Z_INDEX = 590

export function SntGeozoneLayer({
  geozones: geozonesProp,
  orgId,
  visible = true,
  showSelector = true,
  fitBounds = true,
  showPins = true,
}) {
  const { map, glMap } = useSntMap()
  const { api } = useSntUi()

  const [fetchedGeozones, setFetchedGeozones] = useState([])
  const groupRef = useRef(null)

  // Fetch geozones when no explicit list provided.
  useEffect(() => {
    if (geozonesProp || !orgId) return
    let cancelled = false
    api.fetchGeozones(orgId)
      .then(data => { if (!cancelled) setFetchedGeozones(Array.isArray(data) ? data : []) })
      .catch(() => { if (!cancelled) setFetchedGeozones([]) })
    return () => { cancelled = true }
  }, [api, orgId, geozonesProp])

  const geozones = geozonesProp || fetchedGeozones

  const layerVisible = useLayerToggle({
    id: 'geozones',
    label: 'Geozones',
    icon: geozonesIcon,
    defaultVisible: visible,
    enabled: showSelector && geozones.length > 0,
  })

  // Render geozones onto the map.
  useEffect(() => {
    if (!map) return

    if (groupRef.current) {
      groupRef.current.clearLayers()
      map.removeLayer(groupRef.current)
      groupRef.current = null
    }

    if (!layerVisible || !geozones.length) return

    const group = L.featureGroup()
    const tooltipAggregated = L.tooltip({ sticky: true, offset: [0, -4] })
    const polygons = []

    const sorted = [...geozones].sort((a, b) => (a.surface > b.surface ? -1 : 1))

    for (const gz of sorted) {
      if (gz.hideOnMap) continue
      let shape = null

      if (gz.circleGeozone) {
        shape = L.circle(
          [gz.circleGeozone.point.x, gz.circleGeozone.point.y],
          {
            color: gz.borderColor || '#0071A1',
            weight: 1,
            fillColor: gz.contentColor || '#A0C3D8',
            fillOpacity: 0.4,
            radius: gz.circleGeozone.radius,
            _name: gz.name,
          }
        )
      } else if (gz.coordinates?.length) {
        const path = gz.coordinates.map(c => [c.x, c.y])
        shape = L.polygon(path, {
          color: gz.borderColor || '#0071A1',
          weight: 1,
          fillColor: gz.contentColor || '#A0C3D8',
          fillOpacity: 0.4,
          _name: gz.name,
        })
      }

      if (shape) {
        shape.on('mousemove', (e) => {
          const latlng = e.latlng
          const overlapping = polygons.filter(p => {
            if (p instanceof L.Circle) return p.getBounds().contains(latlng)
            return pointInPolygon(latlng, p)
          })
          const names = overlapping.map(p => p.options._name)
          tooltipAggregated.setContent(names.map(escapeHtml).join('<br>'))
          tooltipAggregated.setLatLng(latlng)
          if (!map.hasLayer(tooltipAggregated)) group.addLayer(tooltipAggregated)
        })

        shape.on('mouseout', () => {
          if (map.hasLayer(tooltipAggregated)) group.removeLayer(tooltipAggregated)
        })

        polygons.push(shape)
        group.addLayer(shape)
      }
    }

    group.addTo(map)
    groupRef.current = group

    if (fitBounds && group.getLayers().length > 0) {
      map.fitBounds(group.getBounds(), { padding: [30, 30] })
    }

    return () => {
      group.clearLayers()
      if (map.hasLayer(group)) map.removeLayer(group)
      if (groupRef.current === group) groupRef.current = null
    }
  }, [map, geozones, layerVisible, fitBounds])

  // The zones' pins, below NAME_BADGE_MIN_ZOOM; from it on their name badges.
  useEffect(() => {
    if (!map || !layerVisible || !showPins || !geozones.length) return
    if (!map.getPane(GEOZONE_PIN_PANE)) {
      map.createPane(GEOZONE_PIN_PANE).style.zIndex = GEOZONE_PIN_PANE_Z_INDEX
    }

    const pins = L.markerClusterGroup({
      clusterPane: GEOZONE_PIN_PANE,
      showCoverageOnHover: false,
      spiderfyOnMaxZoom: false,
      zoomToBoundsOnClick: true,
      maxClusterRadius: 60,
      iconCreateFunction: (cluster) => geozoneClusterIcon(cluster.getChildCount()),
    })
    const badges = []
    for (const zone of zonePlaces(geozones)) {
      const pin = L.marker(zone.center, {
        icon: geozonePinIcon({ id: zone.id, name: zone.name, iconUrl: zone.iconUrl }),
        pane: GEOZONE_PIN_PANE,
        keyboard: false,
      })
      // a click shows the whole zone
      pin.on('click', () => map.fitBounds(zone.bounds, { maxZoom: 19 }))
      pins.addLayer(pin)
      if (zone.name) {
        badges.push(L.marker(zone.center, {
          icon: L.divIcon({
            className: 'geozone-name-badge',
            html: geozoneNameLabel(zone.name, zone.color),
            iconSize: null,
            iconAnchor: [0, 0],
          }),
          interactive: false,
          keyboard: false,
          pane: GEOZONE_PIN_PANE,
        }))
      }
    }

    // Close in, the names of the zones in and around the view replace the pins.
    const showPinsOrNames = () => {
      const close = map.getZoom() >= NAME_BADGE_MIN_ZOOM
      if (close) map.removeLayer(pins)
      else if (!map.hasLayer(pins)) map.addLayer(pins)
      const around = map.getBounds().pad(0.5)
      for (const badge of badges) {
        if (close && around.contains(badge.getLatLng())) map.addLayer(badge)
        else map.removeLayer(badge)
      }
    }
    showPinsOrNames()
    map.on('zoomend moveend', showPinsOrNames)

    return () => {
      map.off('zoomend moveend', showPinsOrNames)
      map.removeLayer(pins)
      badges.forEach(badge => map.removeLayer(badge))
    }
  }, [map, geozones, layerVisible, showPins])

  // 3D view: the same zones on the GL map.
  useEffect(() => {
    if (!glMap || !layerVisible || !geozones.length) return
    return addGlGeozones(glMap, geozones, { pins: showPins })
  }, [glMap, geozones, layerVisible, showPins])

  return null
}
