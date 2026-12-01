/**
 * SntDeviceLayer — renders Sensolus device markers inside <SntMap>.
 *
 * Builds on <SntMarkerClusterLayer> with the platform's asset map look
 * (assetPin.js):
 *  - the Sensolus pin: the asset type's colour, the glyph, the name under the
 *    point; alarm, moving, decorator, offline stripes and network location
 *    read from the device (devicePinOptions)
 *  - clusters ringed green for their moving share, with the highest alarm
 *  - popup with device name/serial + lastAddress
 *
 * Props:
 *   devices         - TrackerMetadata-shaped objects (need lastLat / lastLng)
 *   visible         - default true
 *   fitBounds       - default true
 *   cluster         - default true (set false to render plain markers)
 *   renderPopup     - (device) => string | ReactNode override
 *   getPinLook      - (device) => pin options merged over what is read from
 *                     the device: `color` (an asset-type palette key, see
 *                     SNT_PIN_COLORS — the Sensolus API's device has none),
 *                     `iconUrl` (a glyph), `state` ({ text, color? }: a label
 *                     above the pin), `selected`, … Keep it a stable reference.
 *   getMarkerIcon   - (device) => L.Icon: replaces the pin altogether (the
 *                     name then shows as a label above the marker)
 */
import { useEffect, useMemo, useRef } from 'react'
import L from 'leaflet'
import { useSntMap } from './SntMap'
import { SntMarkerClusterLayer } from './SntMarkerClusterLayer'
import { escapeHtml } from './mapUtils'
import { addGlPointLayer } from './gl3d'
import {
  assetPinIcon,
  deviceAlertSeverity,
  deviceIsMoving,
  deviceIsOffline,
  devicePinOptions,
} from './assetPin'

// The classic Sensolus asset marker (the platform's SvgIcon, before its asset
// map moved to the pin of assetPin.js). Kept for apps that build it themselves
// through createDeviceIcon; SntDeviceLayer draws the pin. The body
// (#asset-bg-normal) is filled by state colour; #asset-icon holds a white glyph;
// the motion dot / alert bell show only when requested. Rendered 48×55, viewBox
// "0 8 48 48", tail anchored at [23, 43].
const DEVICE_STATE_COLORS = {
  ONLINE: { bg: '#212851', icon: '#FFFFFF' },
  OFFLINE: { bg: '#B8BFCA', icon: '#FFFFFF' },
}

const ALERT_COLORS = { REMINDER: '#0071A1', WARNING: '#FFCC66', CRITICAL: '#E00000' }

function deviceMarkerSvg({ bg, icon, moving, alertSeverity, network }) {
  const alertColor = ALERT_COLORS[alertSeverity] || ALERT_COLORS.WARNING
  return `<svg width="48" height="55" viewBox="0 8 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">
  <ellipse id="asset-bg-network" visibility="${network ? 'visible' : 'hidden'}" cx="24" cy="48" rx="12.571" ry="2.286" fill="#00A6ED"/>
  <path id="asset-bg-normal" d="M12.571 18.286C11.9806 18.286 11.5 18.7666 11.5 19.357V42.357C11.5 42.9474 11.9806 43.428 12.571 43.428H21.714L24 48L26.286 43.428H35.429C36.0194 43.428 36.5 42.9474 36.5 42.357V19.357C36.5 18.7666 36.0194 18.286 35.429 18.286H12.571Z" fill="${bg}"/>
  <circle id="asset-icon" cx="24" cy="30.857" r="6" fill="${icon}"/>
  <g id="motion" visibility="${moving ? 'visible' : 'hidden'}">
    <circle cx="36.5" cy="20.571" r="6.286" fill="#39CB99"/>
    <path fill-rule="evenodd" clip-rule="evenodd" d="M38.857 20.5714L35.429 22.8574V18.5714L38.857 20.5714Z" fill="white"/>
  </g>
  <g id="alert" visibility="${alertSeverity ? 'visible' : 'hidden'}">
    <path d="M12.114 14.571C12.114 14.1143 11.7714 13.714 11.5 13.714C11.2286 13.714 10.886 14.1143 10.886 14.571V15.5429C9.0857 15.9714 7.1 18.2286 7.1 21.3714V24.6286L6.257 25.4286H16.743L15.9 24.6286V21.3714C15.9 18.2286 13.9143 15.9714 12.114 15.5429V14.571ZM11.5 27.0286C12.3714 27.0286 12.814 26.3714 12.814 25.7143H10.186C10.186 26.3714 10.6286 27.0286 11.5 27.0286Z" fill="${alertColor}"/>
  </g>
</svg>`
}

/**
 * Build a Leaflet divIcon for the classic Sensolus asset marker. The
 * platform's current pin is assetPinIcon() / devicePinOptions().
 * @param {object} opts
 * @param {'ONLINE'|'OFFLINE'} opts.state - colour preset (default ONLINE)
 * @param {string} opts.bgColor - override body colour
 * @param {string} opts.iconColor - override glyph colour
 * @param {boolean} opts.moving - show the green motion indicator
 * @param {'REMINDER'|'WARNING'|'CRITICAL'} opts.alertSeverity - show the alert bell
 * @param {boolean} opts.network - show the network base shadow
 */
export function createDeviceIcon({
  state = 'ONLINE',
  bgColor,
  iconColor,
  moving = false,
  alertSeverity,
  network = false,
} = {}) {
  const preset = DEVICE_STATE_COLORS[state] || DEVICE_STATE_COLORS.ONLINE
  return L.divIcon({
    html: deviceMarkerSvg({
      bg: bgColor || preset.bg,
      icon: iconColor || preset.icon,
      moving,
      alertSeverity,
      network,
    }),
    className: 'snt-device-marker',
    iconSize: [48, 55],
    iconAnchor: [23, 43],
    popupAnchor: [0, -40],
  })
}

// The platform's pin for a device, with an app's own look on top.
const devicePin = (device, look) => assetPinIcon({ ...devicePinOptions(device), ...look })
const defaultDeviceMarkerIcon = (device) => devicePin(device)

// What a device adds to its cluster: moving, its alarm.
const deviceClusterSummary = (device) => ({
  moving: deviceIsMoving(device) && !deviceIsOffline(device),
  alertSeverity: deviceAlertSeverity(device),
})

const defaultLabel = (device) => device.name || device.serial || 'Device'

const defaultPopup = (device) => {
  const label = defaultLabel(device)
  return `<strong>${escapeHtml(label)}</strong>${device.lastAddress ? `<br>${escapeHtml(device.lastAddress)}` : ''}`
}

// Stable references: new ones each render would rebuild the markers (and refit).
const devicePosition = (d) => [d.lastLat, d.lastLng]
const deviceLabel = (d) => escapeHtml(defaultLabel(d))
const DEVICE_LABEL_OFFSET = [0, -25]

export function SntDeviceLayer({
  devices,
  visible = true,
  fitBounds = true,
  cluster = true,
  renderPopup = defaultPopup,
  getPinLook,
  getMarkerIcon,
}) {
  const positioned = useMemo(
    () => (devices || []).filter(d => d.lastLat != null && d.lastLng != null),
    [devices]
  )
  const markerIcon = useMemo(
    () => getMarkerIcon || (getPinLook ? (d) => devicePin(d, getPinLook(d)) : defaultDeviceMarkerIcon),
    [getMarkerIcon, getPinLook]
  )
  // The pin carries the name; a custom marker gets it as a label above.
  const label = getMarkerIcon ? deviceLabel : undefined

  if (cluster) {
    return (
      <SntMarkerClusterLayer
        items={positioned}
        visible={visible}
        fitBounds={fitBounds}
        getPosition={devicePosition}
        getMarkerIcon={markerIcon}
        getClusterSummary={deviceClusterSummary}
        renderPopup={renderPopup}
        renderTooltip={label}
        tooltipOffset={DEVICE_LABEL_OFFSET}
      />
    )
  }

  return (
    <PlainDeviceLayer
      devices={positioned}
      visible={visible}
      fitBounds={fitBounds}
      renderPopup={renderPopup}
      getMarkerIcon={markerIcon}
      renderTooltip={label}
    />
  )
}

function PlainDeviceLayer({ devices, visible, fitBounds, renderPopup, getMarkerIcon, renderTooltip }) {
  const { map, glMap } = useSntMap()
  const groupRef = useRef(null)

  useEffect(() => {
    if (!map) return

    if (groupRef.current) {
      groupRef.current.clearLayers()
      map.removeLayer(groupRef.current)
      groupRef.current = null
    }

    if (!visible || !devices.length) return

    const group = L.featureGroup()
    for (const device of devices) {
      const marker = L.marker([device.lastLat, device.lastLng], { icon: getMarkerIcon(device) })
      marker.bindPopup(renderPopup(device))
      if (renderTooltip) {
        marker.bindTooltip(renderTooltip(device), {
          permanent: true,
          direction: 'top',
          offset: DEVICE_LABEL_OFFSET,
          className: 'snt-device-label',
        })
      }
      group.addLayer(marker)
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
  }, [map, devices, visible, fitBounds, renderPopup, getMarkerIcon, renderTooltip])

  // 3D view: the same markers on the GL map, unclustered.
  useEffect(() => {
    if (!glMap || !visible || !devices.length) return
    return addGlPointLayer(glMap, {
      items: devices,
      getPosition: devicePosition,
      getMarkerIcon,
      renderPopup,
      renderTooltip,
      tooltipOffset: DEVICE_LABEL_OFFSET,
      cluster: false,
    })
  }, [glMap, devices, visible, renderPopup, getMarkerIcon, renderTooltip])

  return null
}
