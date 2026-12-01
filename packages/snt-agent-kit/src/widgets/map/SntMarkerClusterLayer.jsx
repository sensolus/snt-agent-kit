/**
 * SntMarkerClusterLayer — generic clustered marker layer for <SntMap>.
 *
 * The workhorse for any "show a bunch of dots with clustering" need: caller
 * supplies position + icon + (optional) popup; the layer handles clustering.
 *
 * Props:
 *   items              - any[]; the layer doesn't care about shape
 *   getPosition        - (item) => [lat, lng]
 *   getMarkerIcon      - (item) => L.Icon | L.DivIcon
 *   renderPopup        - (item) => string | ReactNode  (HTML string)
 *   getClusterIcon     - (count, summary) => L.Icon (default: the Sensolus
 *                        cluster — the count on a dark disc, its ring green
 *                        for the moving share, the highest alarm as a badge)
 *   getClusterSummary  - (item) => { moving?: boolean, alertSeverity? }: what an
 *                        item adds to its cluster's ring and badge. The summary
 *                        handed to getClusterIcon is { moving: <count>,
 *                        alertSeverity: <highest> }.
 *   visible            - default true
 *   fitBounds          - default false
 *   spiderfyOnMaxZoom  - default true
 *   maxClusterRadius   - default 40
 *   renderTooltip      - (item) => string  (optional permanent label)
 *
 * In <SntMap>'s 3D view the same icons, popups and labels are drawn on the GL
 * map, clustered by GL (no spiderfy there: members split up by zoom 18).
 */
import { useEffect, useRef } from 'react'
import L from 'leaflet'
import { useSntMap } from './SntMap'
import { addGlPointLayer } from './gl3d'
import { assetClusterIcon, severityOfRank, severityRank } from './assetPin'

const defaultClusterIcon = (count, summary) => assetClusterIcon({ count, ...summary })

// The members' summary: how many move, the highest alarm.
function summarize(items, getClusterSummary) {
  let moving = 0
  let rank = 0
  for (const item of items) {
    const s = getClusterSummary(item) || {}
    if (s.moving) moving++
    rank = Math.max(rank, severityRank(s.alertSeverity))
  }
  return { moving, alertSeverity: severityOfRank(rank) }
}

// One array, not a fresh default per render: it is an effect dependency.
const DEFAULT_TOOLTIP_OFFSET = [0, -32]

export function SntMarkerClusterLayer({
  items,
  getPosition,
  getMarkerIcon,
  renderPopup,
  getClusterIcon,
  getClusterSummary,
  visible = true,
  fitBounds = false,
  spiderfyOnMaxZoom = true,
  maxClusterRadius = 40,
  renderTooltip,
  tooltipOffset = DEFAULT_TOOLTIP_OFFSET,
}) {
  const { map, glMap } = useSntMap()
  const clusterRef = useRef(null)

  useEffect(() => {
    if (!map) return

    if (clusterRef.current) {
      clusterRef.current.clearLayers()
      map.removeLayer(clusterRef.current)
      clusterRef.current = null
    }

    if (!visible || !items?.length) return

    const cluster = L.markerClusterGroup({
      spiderfyOnMaxZoom,
      showCoverageOnHover: false,
      maxClusterRadius,
      iconCreateFunction(clusterObj) {
        const members = clusterObj.getAllChildMarkers()
        const summary = getClusterSummary
          ? summarize(members.map(m => m.options.sntItem), getClusterSummary)
          : undefined
        return (getClusterIcon || defaultClusterIcon)(members.length, summary)
      },
    })

    for (const item of items) {
      const pos = getPosition(item)
      if (!pos || pos[0] == null || pos[1] == null) continue

      const marker = L.marker(pos, { icon: getMarkerIcon(item), sntItem: item })
      if (renderPopup) marker.bindPopup(renderPopup(item))
      if (renderTooltip) {
        marker.bindTooltip(renderTooltip(item), {
          permanent: true,
          direction: 'top',
          offset: tooltipOffset,
          className: 'snt-device-label',
        })
      }
      cluster.addLayer(marker)
    }

    cluster.addTo(map)
    clusterRef.current = cluster

    if (fitBounds && cluster.getLayers().length > 0) {
      map.fitBounds(cluster.getBounds(), { padding: [30, 30] })
    }

    return () => {
      cluster.clearLayers()
      if (map.hasLayer(cluster)) map.removeLayer(cluster)
      if (clusterRef.current === cluster) clusterRef.current = null
    }
  }, [
    map,
    items,
    visible,
    fitBounds,
    spiderfyOnMaxZoom,
    maxClusterRadius,
    getPosition,
    getMarkerIcon,
    renderPopup,
    getClusterIcon,
    getClusterSummary,
    renderTooltip,
    tooltipOffset,
  ])

  // 3D view: the same markers on the GL map.
  useEffect(() => {
    if (!glMap || !visible || !items?.length) return
    return addGlPointLayer(glMap, {
      items,
      getPosition,
      getMarkerIcon,
      renderPopup,
      renderTooltip,
      tooltipOffset,
      getClusterIcon: getClusterIcon || defaultClusterIcon,
      getClusterSummary,
      clusterRadius: maxClusterRadius,
    })
  }, [
    glMap,
    items,
    visible,
    maxClusterRadius,
    getPosition,
    getMarkerIcon,
    renderPopup,
    getClusterIcon,
    getClusterSummary,
    renderTooltip,
    tooltipOffset,
  ])

  return null
}
