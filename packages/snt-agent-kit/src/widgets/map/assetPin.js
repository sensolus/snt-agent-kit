/**
 * assetPin — the Sensolus map pin, cluster and geozone markers.
 * ============================================================================
 * Ported from the Sensolus platform (STIC-16128, stickntrack-react
 * src/components/Leaflet/Map/Marker/AssetPinIcon.ts, assetMarker.ts,
 * ClusterIcon.tsx, GeozoneMarkerIcon.ts, utils/assetGlyph.ts and the badge /
 * cluster parts of LayerGeozone.ts; styles: sass/asset-pin.scss → the kit's
 * snt-theme.css). Keep the two in step.
 *
 * The pin: a rounded body in the asset type's colour with a white outline and
 * a soft shadow, the asset's glyph in white; status in fixed places: alarm top
 * left, moving top right, the decorator colour as a dot bottom left, the name
 * in a white label under the point, an optional state label above the pin.
 * Offline keeps the colour with grey stripes and drops moving. A network
 * (approximate) location gets a light blue ellipse under the point. Hover grows
 * the pin from its point; selected grows it more, with a blue ring.
 *
 * Not ported: an uploaded icon that is a whole marker of its own (the platform
 * draws that drawing as-is); here its glyph is cut out like the system icons'.
 * ============================================================================
 */
import L from 'leaflet'

/** The pin's box (44 × 52) and its point, the location. */
export const PIN_SIZE = [44, 52]
export const PIN_ANCHOR = [22, 40]

/** From this Leaflet zoom on, geozones show their name badge instead of their pin. */
export const NAME_BADGE_MIN_ZOOM = 16

// The asset-type / state colour palette (the platform's $State_Colors), by the
// key the server stores: [colour, soft background, text]. Keys are slots, not
// hues ("YELLOW" is brown).
const PALETTE = {
  RED: ['#e00000', '#fcd0d0', '#7a0000'],
  VERMILION: ['#e86124', '#ffd7c9', '#69290d'],
  ORANGE: ['#ffa858', '#ffe2c0', '#664323'],
  AMBER: ['#ffcc66', '#ffecbf', '#664d00'],
  YELLOW: ['#543200', '#efdecc', '#543200'],
  LIME: ['#1e8e45', '#cbebd0', '#044e20'],
  GREEN: ['#39cb99', '#c6f0de', '#0f5132'],
  EMERALD: ['#009d9d', '#c1ebea', '#004a4a'],
  TEAL: ['#3fd0fb', '#bee9fa', '#00475a'],
  CYAN: ['#0071a1', '#c4e2f0', '#003b55'],
  SKY: ['#212851', '#c8d4eb', '#212851'],
  BLUE: ['#535e6f', '#e0e0e0', '#3d3d3d'],
  INDIGO: ['#834cae', '#ead9fc', '#4e2f68'],
  VIOLET: ['#a900d5', '#efd8f8', '#542c63'],
  PURPLE: ['#f57dff', '#f3d7f4', '#592a5d'],
  MAGENTA: ['#950000', '#ffd6d0', '#950000'],
}

/** The palette keys an asset type or a state colour can take, in palette order. */
export const SNT_PIN_COLORS = Object.keys(PALETTE)

const paletteOf = (color) => PALETTE[String(color || '').trim().toUpperCase()]

/** A palette colour as a fill; undefined for none. */
export const pinColorFill = (color) => paletteOf(color)?.[0]

/** The markers' dark blue: an asset type without a colour. */
export const DEFAULT_PIN_FILL = '#212851'
/** Infrastructure pins ($Sensolus_Pink_Dark). */
export const INFRA_PIN_FILL = '#a900d5'
/** Geozone pins and clusters ($Sensolus_Geozone_Green). */
export const GEOZONE_PIN_FILL = '#37A857'

const SVG_NS = 'http://www.w3.org/2000/svg'
// the pin's shape, 44 x 52, its point at (22, 40)
const BODY =
  'M14 6H30A6 6 0 0 1 36 12V28A6 6 0 0 1 30 34H26L22 40L18 34H14A6 6 0 0 1 8 28V12A6 6 0 0 1 14 6Z'
// a geozone's shield in the pin's box, its point on the pin's point
const ZONE = 'M22 6L36 8.8V28L25.9 30.5L22 40L18.1 30.5L8 28V8.8Z'
// SntAlertsIcon, 16 x 16
const BELL =
  'M8.8 0.8C8.8 0.36 8.44 0 8 0C7.56 0 7.2 0.36 7.2 0.8V1.664C4.928 2.048 3.2 4.024 3.2 6.4V11.2L0.800003 13.6H15.2L12.8 11.2V6.4C12.8 4.024 11.072 2.048 8.8 1.664V0.8ZM8 16C8.88 16 9.6 15.28 9.6 14.4H6.4C6.4 15.28 7.12 16 8 16Z'
const PLAY = 'M3.4 2.6L7.4 5L3.4 7.4Z'
const WHITE = '#ffffff'
const SELECTION = '#00a6ed' // Sensolus_UI_Selected
const OFFLINE_STRIPE = '#b8bfca' // $Sensolus_Grey_Light
const PLAIN_STATE = '#535e6f' // $Sensolus_Grey: a state without a palette colour
const NAVY = '#212851'
const NETWORK = '#00a6ed' // the classic marker's network ellipse
const ALERT_COLORS = { REMINDER: '#0071a1', WARNING: '#ffcc66', CRITICAL: '#e00000' }
const CLUSTER_BG = '#304269' // Sensolus_BG_Blue
const CLUSTER_HOVER_BG = '#EFF3F4' // Sensolus_BG_LightBlue
const MOVING = '#39CB99'

// The platform's default glyphs, inline: the device cube (drawn white) and the
// geozone glyph (used as a mask).
const svgDataUri = (svg) => `data:image/svg+xml,${encodeURIComponent(svg)}`
export const DEVICE_GLYPH = svgDataUri(
  '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg"><path fill-rule="evenodd" clip-rule="evenodd" d="M10 2.28792L3 6.17681L10 9.5L17 6.17681L10 2.28792ZM19 5L10 0L1 5V15L10 20L19 15V5Z" fill="#212851"/></svg>',
)
export const GEOZONE_GLYPH = svgDataUri(
  '<svg xmlns="http://www.w3.org/2000/svg" width="28" height="28" viewBox="0 0 28 28" fill="none"><path fill-rule="evenodd" clip-rule="evenodd" d="M5.58576 8.41419L0 13.9999L14 27.9999L28 13.9999L22.4142 8.41418L21 9.8284L21.682 10.5104L13.9498 18.2427L6.26773 10.5606L6.99997 9.8284L5.58576 8.41419ZM17.1569 16.4498L22.3891 11.2175L25.1716 13.9999L19.9393 19.2322L17.1569 16.4498ZM11.2176 22.3891L16.4498 17.1569L19.2322 19.9393L14 25.1715L11.2176 22.3891ZM13.2426 18.9498L10.5104 21.682L2.82843 13.9999L5.56062 11.2677L13.2426 18.9498Z" fill="#FFFFFF"/><path fill-rule="evenodd" clip-rule="evenodd" d="M7 7L14 0L21 7L14 14L7 7ZM16.7574 7L14 9.75736L11.2426 7L14 4.24264L16.7574 7Z" fill="#FFFFFF"/></svg>',
)

// colours that reach an attribute or a style: plain hex only, or a numeric hsl()
const hexOrNull = (color) =>
  color && /^(#[0-9a-fA-F]{3,8}|hsl\(-?\d+, \d+%, \d+%\))$/.test(String(color).trim()) ? String(color).trim() : null

const el = (tag, className) => {
  const node = document.createElement(tag)
  node.className = className
  return node
}

const svg = (tag, attributes) => {
  const node = document.createElementNS(SVG_NS, tag)
  Object.entries(attributes).forEach(([key, value]) => node.setAttribute(key, String(value)))
  return node
}

const icon = (viewBox, path, fill) => {
  const node = svg('svg', { viewBox, 'aria-hidden': 'true' })
  node.append(svg('path', { d: path, fill }))
  return node
}

// ---------------------------------------------------------------------------
// Glyphs (utils/assetGlyph.ts). An icon that is a whole old-style marker (a pin
// body plus the glyph in <g id="asset-icon">) would draw as a white blob: a
// same-origin SVG is fetched once and its glyph cut out. Another origin cannot
// be read (CORS) and is drawn as it is — give such pins a plain glyph.
// ---------------------------------------------------------------------------

const glyphs = new Map()
const loading = new Map()

const numbers = (text) => (text ?? '').match(/-?\d*\.?\d+(e-?\d+)?/gi)?.map(Number) ?? []

// the glyph group of a marker without a transform, as a square SVG around its shapes
const glyphSvgInPlace = (doc, group) => {
  const serializer = new XMLSerializer()
  const defs = Array.from(doc.getElementsByTagName('defs')).map((node) => serializer.serializeToString(node)).join('')
  const content = defs + serializer.serializeToString(group)
  let viewBox = doc.documentElement.getAttribute('viewBox')
  const probe = document.createElementNS(SVG_NS, 'svg')
  probe.setAttribute('style', 'position:absolute;width:0;height:0;overflow:hidden;visibility:hidden')
  probe.innerHTML = content
  document.body.appendChild(probe)
  try {
    const box = probe.lastElementChild?.getBBox?.()
    if (box && box.width > 0 && box.height > 0) {
      const side = Math.max(box.width, box.height)
      viewBox = `${box.x + box.width / 2 - side / 2} ${box.y + box.height / 2 - side / 2} ${side} ${side}`
    }
  } catch {
    // no layout: the marker's viewBox
  } finally {
    probe.remove()
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox ?? '0 0 24 24'}" fill="none">${content}</svg>`
}

/** The glyph of an icon drawn as a marker, as a standalone SVG; null when it is a glyph already. */
export function glyphSvgFromMarker(svgText) {
  let doc
  try {
    doc = new DOMParser().parseFromString(svgText, 'image/svg+xml')
  } catch {
    return null
  }
  if (doc.getElementsByTagName('parsererror').length > 0) return null
  const group = doc.querySelector('[id="asset-icon"]')
  if (!group) return null
  const serializer = new XMLSerializer()
  // infrastructure icons: the glyph's own shapes each carry the id, in a 30 × 35 marker
  if (group.tagName !== 'g') {
    const shapes = Array.from(doc.querySelectorAll('[id="asset-icon"]')).map((n) => serializer.serializeToString(n)).join('')
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="7 5 16 16" width="16" height="16" fill="none">${shapes}</svg>`
  }
  const transform = group.getAttribute('transform') ?? ''
  if (!transform) return glyphSvgInPlace(doc, group)
  const scale = numbers(/scale\(([^)]*)\)/.exec(transform)?.[1])[0] || 1
  const [tx, ty] = numbers(/translate\(([^)]*)\)/.exec(transform)?.[1])
  const systemIcon = tx === 15 && ty === 11
  const side = (systemIcon ? 16 : 0.914 * 20) / scale
  const content = Array.from(group.childNodes).map((n) => serializer.serializeToString(n)).join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${side} ${side}" width="${side}" height="${side}" fill="none">${content}</svg>`
}

// the icon URL without the platform's map template (the server must not wrap the glyph in a pin)
const plainIconUrl = (src) => {
  const [path, query = ''] = src.split('?')
  if (!query) return src
  const params = new URLSearchParams(query)
  params.delete('includeMapTemplate')
  const rest = params.toString()
  return rest ? `${path}?${rest}` : path
}

const isSameOrigin = (src) => {
  try {
    return new URL(src, window.location.origin).origin === window.location.origin
  } catch {
    return false
  }
}

const getAssetGlyph = (src) => (src ? glyphs.get(plainIconUrl(src)) : DEVICE_GLYPH)

/** What to draw for an icon: fetched (once) and its glyph cut out when it is a marker. */
export function loadAssetGlyph(src) {
  if (!src) return Promise.resolve(DEVICE_GLYPH)
  const url = plainIconUrl(src)
  const known = glyphs.get(url)
  if (known) return Promise.resolve(known)
  if (url.startsWith('data:') || url.startsWith('blob:') || !isSameOrigin(url)) {
    glyphs.set(url, url)
    return Promise.resolve(url)
  }
  const pending = loading.get(url)
  if (pending) return pending
  const load = fetch(url, { credentials: 'same-origin' })
    .then(async (response) => {
      if (!response.ok) return DEVICE_GLYPH
      const type = response.headers.get('content-type') ?? ''
      if (!type.includes('svg') && !url.split('?')[0].endsWith('.svg')) return url
      const text = await response.text()
      const glyph = glyphSvgFromMarker(text) ?? text
      return URL.createObjectURL(new Blob([glyph], { type: 'image/svg+xml' }))
    })
    .catch(() => DEVICE_GLYPH)
    .then((drawn) => {
      glyphs.set(url, drawn)
      loading.delete(url)
      return drawn
    })
  loading.set(url, load)
  return load
}

const glyphImage = (iconUrl) => {
  const img = el('img', 'asset-pin__glyph snt-asset-type-glyph-white')
  img.alt = ''
  img.onerror = () => {
    img.onerror = null
    img.src = DEVICE_GLYPH
  }
  const known = getAssetGlyph(iconUrl)
  if (known) img.src = known
  else loadAssetGlyph(iconUrl).then((glyph) => { img.src = glyph })
  return img
}

const cssUrl = (src) => `url("${src.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}")`

// the glyph in a colour: a box of the colour with the glyph as its mask
const glyphTint = (iconUrl, color, fallback) => {
  const span = el('span', 'asset-pin__glyph asset-pin__glyph--tint')
  span.style.backgroundColor = color
  const draw = (loaded) => {
    const glyph = loaded === DEVICE_GLYPH && fallback ? fallback : loaded
    span.style.setProperty('-webkit-mask-image', cssUrl(glyph))
    span.style.setProperty('mask-image', cssUrl(glyph))
  }
  const known = getAssetGlyph(iconUrl)
  if (known) draw(known)
  else loadAssetGlyph(iconUrl).then(draw)
  return span
}

// ---------------------------------------------------------------------------
// The pin
// ---------------------------------------------------------------------------

/** The alarm badge of a pin: also on the asset clusters. */
export function alertBadge(severity) {
  const badge = el('span', 'asset-pin__badge asset-pin__badge--alert')
  badge.style.backgroundColor = ALERT_COLORS[severity] ?? ALERT_COLORS.REMINDER
  // the warning yellow is too light for a white bell
  badge.append(icon('0 0 16 16', BELL, severity === 'WARNING' ? NAVY : WHITE))
  return badge
}

const movingBadge = () => {
  const badge = el('span', 'asset-pin__badge asset-pin__badge--moving')
  badge.append(icon('0 0 10 10', PLAY, WHITE))
  return badge
}

const offlineHatch = (id, fill) => {
  const pattern = svg('pattern', { id, patternUnits: 'userSpaceOnUse', width: 4.4, height: 4.4, patternTransform: 'rotate(45)' })
  pattern.append(svg('rect', { width: 4.4, height: 4.4, fill }), svg('rect', { width: 2.2, height: 4.4, fill: OFFLINE_STRIPE }))
  const defs = svg('defs', {})
  defs.append(pattern)
  return defs
}

// the body: its outline in the colour (striped when offline), the selection ring, the network ellipse
const pinBody = (o, fill, outline, offline) => {
  const body = svg('svg', { class: 'asset-pin__body', width: 44, height: 52, viewBox: '0 0 44 52', 'aria-hidden': 'true' })
  let bodyFill = fill
  if (offline) {
    const hatchId = `asset-pin-hatch-${o.id}`
    body.append(offlineHatch(hatchId, fill))
    bodyFill = `url(#${hatchId})`
  }
  body.append(svg('path', {
    class: 'asset-pin__ring', d: outline, fill: 'none', stroke: SELECTION, 'stroke-width': 8, 'stroke-linejoin': 'round',
  }))
  if (o.network) {
    body.append(svg('ellipse', { class: 'asset-pin__network', cx: 22, cy: 40, rx: 14, ry: 2.6, fill: NETWORK }))
  }
  body.append(svg('path', {
    d: outline,
    fill: o.inverted ? WHITE : bodyFill,
    stroke: o.inverted ? fill : WHITE,
    'stroke-width': o.inverted ? 3.5 : 2.5,
    'stroke-linejoin': 'round',
    'paint-order': 'stroke',
  }))
  return body
}

let pinSeq = 0

/**
 * Draw a pin into `div` (its children are replaced). Options:
 *   name, iconUrl, color (palette key), fill (hex, instead of a palette colour),
 *   shape ('pin' | 'zone'), inverted, glyphFallback, offline, moving, network,
 *   alertSeverity ('REMINDER' | 'WARNING' | 'CRITICAL'), decoratorColor (hex),
 *   state ({ text, color? }), selected
 */
export function fillAssetPin(div, o) {
  const fill = hexOrNull(o.fill) ?? pinColorFill(o.color) ?? DEFAULT_PIN_FILL
  const outline = o.shape === 'zone' ? ZONE : BODY
  const offline = Boolean(o.offline)
  const moving = Boolean(o.moving) && !offline
  const state = o.state?.text ? o.state : null

  div.classList.add('asset-pin')
  div.classList.toggle('is-offline', offline)
  div.classList.toggle('asset-pin--flagged', Boolean(state))
  div.classList.toggle('asset-pin--zone', o.shape === 'zone')
  if (o.selected !== undefined) div.classList.toggle('selected', Boolean(o.selected))

  const pin = el('div', 'asset-pin__pin')
  pin.append(
    pinBody(o, fill, outline, offline),
    o.inverted ? glyphTint(o.iconUrl, fill, o.glyphFallback) : glyphImage(o.iconUrl),
  )

  const decorator = hexOrNull(o.decoratorColor)
  if (decorator) {
    const dot = el('span', 'asset-pin__decorator')
    dot.style.backgroundColor = decorator
    pin.append(dot)
  }

  // the badges on the pin's corners; a state label carries its own copy, shown instead (snt-theme.css)
  if (o.alertSeverity) pin.append(alertBadge(o.alertSeverity))
  if (moving) pin.append(movingBadge())

  if (state) {
    const flag = el('div', 'asset-pin__flag')
    flag.classList.toggle('has-alert', Boolean(o.alertSeverity))
    flag.classList.toggle('has-moving', moving)
    const palette = paletteOf(state.color)
    if (offline) {
      // an offline tracker's last known state: its colour, faded
      const faded = palette ?? PALETTE.SKY
      flag.style.backgroundColor = faded[1]
      flag.style.color = faded[2]
    } else {
      flag.style.backgroundColor = palette?.[0] ?? PLAIN_STATE
    }
    flag.title = state.text
    const text = el('span', 'asset-pin__flag-text')
    text.textContent = state.text
    flag.append(text)
    if (o.alertSeverity) flag.append(alertBadge(o.alertSeverity))
    if (moving) flag.append(movingBadge())
    pin.append(flag)
  }

  const children = [pin]
  if (o.name) {
    const name = el('div', 'asset-pin__name')
    name.textContent = o.name
    children.push(name)
  }
  div.replaceChildren(...children)
}

const AssetPinIcon = L.Icon.extend({
  options: {
    className: 'asset-pin-icon',
    iconSize: PIN_SIZE,
    // the point of the pin is the location
    iconAnchor: PIN_ANCHOR,
    // popups open above the body (its top at 6)
    popupAnchor: [0, -34],
    selectable: true,
  },

  createIcon() {
    const o = this.options
    const div = document.createElement('div')
    this._setIconStyles(div, 'icon')
    fillAssetPin(div, o)
    if (o.selectable !== false) {
      // hover grows the pin from its point (snt-theme.css)
      div.addEventListener('mouseenter', () => div.classList.add('is-hover'))
      div.addEventListener('mouseleave', () => div.classList.remove('is-hover'))
    }
    return div
  },

  createShadow() {
    return null
  },
})

/** A Leaflet icon drawing the Sensolus pin; options as fillAssetPin, plus selectable (hover). */
export function assetPinIcon(options = {}) {
  return new AssetPinIcon({ ...options, id: options.id ?? `p${++pinSeq}` })
}

/** An infrastructure device's pin: the pin in the infrastructure colour. */
export function infraPinIcon({ name, iconUrl, ...rest } = {}) {
  return assetPinIcon({ ...rest, name, iconUrl, fill: INFRA_PIN_FILL })
}

/** A geozone's pin: the shield, white with the geozone green as border and glyph; no hover. */
export function geozonePinIcon({ name, iconUrl, ...rest } = {}) {
  return assetPinIcon({
    ...rest,
    name,
    iconUrl: iconUrl || GEOZONE_GLYPH,
    glyphFallback: GEOZONE_GLYPH,
    fill: GEOZONE_PIN_FILL,
    shape: 'zone',
    inverted: true,
    selectable: false,
  })
}

// ---------------------------------------------------------------------------
// What a device's pin shows (assetMarker.ts devicePinLook / assetPinOptions),
// from the fields of the Sensolus API's device (TrackerMetadata) and the
// platform's search rows.
// ---------------------------------------------------------------------------

const MOVING_ACTIVITIES = ['START', 'EXIT', 'ON_THE_MOVE']

/** Whether a device shows as offline. */
export const deviceIsOffline = (d) =>
  d?.status === 'OFFLINE' ||
  d?.trackerStatus === 'OFFLINE' ||
  d?.connectionState === 'OFFLINE' ||
  d?.state === 'OFFLINE' ||
  d?.online === false ||
  d?.offline === true

/** Whether a device shows as moving. */
export const deviceIsMoving = (d) =>
  MOVING_ACTIVITIES.includes(d?.lastActivity) ||
  MOVING_ACTIVITIES.includes(d?.lastActivityState) ||
  d?.activityState === 'moving' ||
  d?.moving === true

/** A device's highest alarm severity, if any. */
export const deviceAlertSeverity = (d) => d?.highestSeverity ?? d?.alertSeverity ?? null

// the asset type's colour: a search row's column, an asset type object, or the leaf of a path that carries one
const deviceAssetTypeColor = (d) => {
  if (d?.assetTypeColor) return d.assetTypeColor
  if (d?.assetType && !Array.isArray(d.assetType) && typeof d.assetType === 'object') return d.assetType.color ?? null
  const path = Array.isArray(d?.assetType) ? d.assetType : d?.lastAssetTypes
  if (Array.isArray(path) && path.length) {
    const leaf = [...path].sort((a, b) => (a.depth ?? 0) - (b.depth ?? 0))[path.length - 1]
    return leaf?.color ?? null
  }
  return null
}

/** The pin options of a device: name, colour, glyph, decorator and status. */
export function devicePinOptions(device) {
  return {
    id: device?.id ?? device?.serial,
    name: device?.name || device?.serial,
    iconUrl: device?.iconUrl ?? null,
    color: deviceAssetTypeColor(device),
    decoratorColor: device?.decoratorColor ?? null,
    offline: deviceIsOffline(device),
    moving: deviceIsMoving(device),
    network: device?.lastLocationSource === 'network',
    alertSeverity: deviceAlertSeverity(device),
  }
}

// ---------------------------------------------------------------------------
// Clusters (ClusterIcon.tsx)
// ---------------------------------------------------------------------------

const SEVERITIES = [null, 'REMINDER', 'WARNING', 'CRITICAL']
/** A severity as a rank (0 = none), for aggregating clusters. */
export const severityRank = (severity) => Math.max(0, SEVERITIES.indexOf(severity ?? null))
export const severityOfRank = (rank) => SEVERITIES[rank] ?? null

// an annulus sector from 12 o'clock, clockwise, as d3's arc() draws it
const ringArc = (inner, outer, angle) => {
  const a = Math.min(angle, Math.PI * 2 - 1e-6)
  const pt = (r, t) => [r * Math.sin(t), -r * Math.cos(t)].map((v) => v.toFixed(3)).join(' ')
  const large = a > Math.PI ? 1 : 0
  return `M${pt(outer, 0)}A${outer} ${outer} 0 ${large} 1 ${pt(outer, a)}L${pt(inner, a)}A${inner} ${inner} 0 ${large} 0 ${pt(inner, 0)}Z`
}

const clusterWidth = (count) => (count >= 1000 ? 56 : count >= 100 ? 48 : 40)

const AssetClusterIcon = L.Icon.extend({
  options: { className: 'cluster-svg-icon', count: 0, motion: null, alertSeverity: null },

  createIcon() {
    const o = this.options
    const width = o.width
    const div = document.createElement('div')
    const center = width / 2
    const radius = width / 2 - 1
    const innerRadius = width / 2 - 3
    const centerRadius = width / 2 - 5
    const digits = String(o.count).length
    const maxFontSize = Math.floor((centerRadius * 2 - 4) / (0.6 * digits))
    const fontSize = Math.min(Math.max(11, Math.round(width * 0.3)), Math.max(9, maxFontSize))

    const root = svg('svg', { width, height: width, viewBox: `0 0 ${width} ${width}`, 'shape-rendering': 'geometricPrecision' })
    const g = svg('g', { transform: `translate(${center},${center})` })
    // white backing disc: the gap between the ring and the centre
    g.append(svg('circle', { r: radius, fill: WHITE }))
    g.append(svg('path', {
      d: ringArc(innerRadius, radius, Math.PI * 2), fill: CLUSTER_BG, stroke: CLUSTER_BG, 'stroke-width': 0.5,
    }))
    // the moving share of the members, in green
    if (o.motion) {
      g.append(svg('path', {
        d: ringArc(innerRadius, radius, (o.motion / 100) * Math.PI * 2), fill: MOVING, stroke: MOVING, 'stroke-width': 0.5,
      }))
    }
    const bg = svg('circle', { class: 'cluster-bg', r: centerRadius, fill: CLUSTER_BG })
    const text = svg('text', {
      class: 'cluster-text',
      fill: WHITE,
      style: `text-anchor:middle;dominant-baseline:central;font-size:${fontSize}px;font-weight:bold;font-family:Arial, sans-serif`,
    })
    text.textContent = String(o.count)
    g.append(bg, text)
    root.append(g)
    div.append(root)

    // the pins' alarm badge (14 px), centred on the ring at its top left
    if (o.alertSeverity) {
      const badge = alertBadge(o.alertSeverity)
      const offset = center - radius * Math.SQRT1_2 - 7
      badge.style.left = `${offset}px`
      badge.style.top = `${offset}px`
      div.append(badge)
    }

    this._setIconStyles(div, 'icon')
    div.addEventListener('mouseenter', () => {
      bg.setAttribute('fill', CLUSTER_HOVER_BG)
      text.setAttribute('fill', NAVY)
    })
    div.addEventListener('mouseleave', () => {
      bg.setAttribute('fill', CLUSTER_BG)
      text.setAttribute('fill', WHITE)
    })
    return div
  },

  createShadow() {
    return null
  },
})

/**
 * The asset cluster: the count on a dark disc, its ring green for the share of
 * moving members, the highest alarm as the pins' badge.
 *   count, moving (members moving), alertSeverity
 */
export function assetClusterIcon({ count, moving = 0, alertSeverity = null }) {
  const width = clusterWidth(count)
  return new AssetClusterIcon({
    count,
    motion: count ? (moving / count) * 100 : 0,
    alertSeverity,
    width,
    iconSize: [width, width],
    iconAnchor: [width / 2, width / 2],
  })
}

/** A geozone cluster: a white hexagon, the geozone green as border and count. */
export function geozoneClusterIcon(count) {
  let width = 24
  let textSize = 11
  if (count >= 500 && count < 5000) {
    width = 36
    textSize = 7
  } else if (count >= 5000) {
    width = 44
    textSize = 6
  }
  const green = GEOZONE_PIN_FILL
  return L.divIcon({
    className: 'cluster-svg-geozone',
    html: `<svg width="${width}" height="${width}" viewBox="-1.5 -1.5 25 27" fill="none" xmlns="http://www.w3.org/2000/svg">`
      + `<path d="M11 0L21.7999 6V18L11 24L0.199951 18V6L11 0Z" fill="${WHITE}" stroke="${green}" stroke-width="2" stroke-linejoin="round" vector-effect="non-scaling-stroke"></path>`
      + `<text x="11" y="12" font-size="${textSize}" font-weight="bold" transform="translate(0, 3.5)" text-anchor="middle" fill="${green}">${Number(count)}</text>`
      + '</svg>',
    iconSize: [width, width],
    iconAnchor: [width / 2, width / 2],
  })
}

/** A zone's name badge, in the zone's border colour, centred on its point. */
export function geozoneNameLabel(name, color) {
  const label = document.createElement('span')
  label.className = 'geozone-name-badge__label'
  label.textContent = name
  label.style.background = hexOrNull(color) ?? GEOZONE_PIN_FILL
  return label
}

// ---------------------------------------------------------------------------
// Name declutter (pinNameDeclutter.ts): a pin shows its name only while that
// name overlaps no other pin's name and no other pin's state label. A hovered
// or selected pin always shows its own (snt-theme.css).
// ---------------------------------------------------------------------------

const MARGIN = 2

const overlappingPairs = (boxes) => {
  const order = boxes.map((_, i) => i).sort((a, b) => boxes[a].left - boxes[b].left)
  const pairs = []
  let active = []
  for (const index of order) {
    const box = boxes[index]
    active = active.filter((other) => boxes[other].right + MARGIN > box.left)
    for (const other of active) {
      const c = boxes[other]
      if (c.top < box.bottom + MARGIN && box.top < c.bottom + MARGIN) pairs.push(other < index ? [other, index] : [index, other])
    }
    active.push(index)
  }
  return pairs
}

const hiddenNames = (labels) => {
  const hidden = new Set()
  for (const [a, b] of overlappingPairs(labels)) {
    const first = labels[a]
    const second = labels[b]
    if (first.pin === second.pin) continue
    if (first.kind === 'name' && second.kind === 'name') {
      if (first.layer <= second.layer) hidden.add(second.pin)
      if (second.layer <= first.layer) hidden.add(first.pin)
    } else if (first.kind === 'name') {
      hidden.add(first.pin)
    } else if (second.kind === 'name') {
      hidden.add(second.pin)
    }
  }
  return hidden
}

/**
 * One pass over the pins under `root`: all reads first, then all writes.
 * Asset pins outrank geozone pins (a zone's name gives way).
 */
export function declutterPinNames(root) {
  const pins = []
  const labels = []
  const add = (element, pin, kind, layer) => {
    if (!element) return
    const rect = element.getBoundingClientRect()
    if (rect.width === 0) return
    labels.push({ left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom, pin, kind, layer })
  }
  root.querySelectorAll('.asset-pin').forEach((pin) => {
    if (pin.style.opacity === '0') return
    const index = pins.push(pin) - 1
    const layer = pin.classList.contains('asset-pin--zone') ? 1 : 0
    add(pin.querySelector('.asset-pin__name'), index, 'name', layer)
    add(pin.querySelector('.asset-pin__flag'), index, 'state', layer)
  })
  const hidden = hiddenNames(labels)
  pins.forEach((pin, index) => pin.classList.toggle('is-name-hidden', hidden.has(index)))
}

/**
 * Keep the names under `root` decluttered: whenever pins are added or
 * removed, and on `subscribe(run)` (map moves). At most one pass per frame.
 * `ignore(node)` skips DOM changes that cannot be pins (tiles loading).
 * Returns the stop function.
 */
export function watchPinNames(root, subscribe, ignore) {
  let frame = 0
  const run = () => {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => declutterPinNames(root))
  }
  const observer = new MutationObserver((records) => {
    if (!ignore || records.some((r) => !ignore(r.target))) run()
  })
  observer.observe(root, { childList: true, subtree: true })
  const unsubscribe = subscribe(run)
  run()
  return () => {
    observer.disconnect()
    unsubscribe?.()
    cancelAnimationFrame(frame)
  }
}
