/**
 * Platform bridge: ask the Sensolus platform page that frames this app to do
 * something on its behalf — open an asset, a geozone, an organisation, another
 * page of this app, or reload itself.
 *
 * Protocol v1 (`window.postMessage`): the app posts
 *   { source: 'sensolus-agent', version: 1, id, request }
 * to its parent, and the platform answers exactly once with
 *   { source: 'sensolus-platform', version: 1, id, type: 'result', ok, error? }.
 * The platform's side is useAgentBridge.ts in stickntrack-react; it runs in the
 * agent's menu pages and in its asset page tabs, and acts with the user's own
 * permissions.
 *
 * Every function returns a Promise that resolves to `true` once the platform
 * accepted the request, or rejects with a SntBridgeError whose `code` is one of
 * the platform's (invalid_payload, unsupported_type, unsupported_target,
 * not_found, internal_error) or one of this client's: `not_embedded` (the app
 * does not run in a platform frame) and `timeout` (no answer in time).
 */

const AGENT_SOURCE = 'sensolus-agent'
const PLATFORM_SOURCE = 'sensolus-platform'
const PROTOCOL_VERSION = 1
// The platform answers at once; only a parent that is not the platform stays silent.
const TIMEOUT_MS = 10000

export class SntBridgeError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'SntBridgeError'
    this.code = code
  }
}

let platformOrigin
const pending = new Map()
let counter = 0
let listening = false

/** The origin of the platform page framing this app, or null when it is not framed. */
export function getPlatformOrigin() {
  if (platformOrigin !== undefined) return platformOrigin
  platformOrigin = null
  if (typeof window === 'undefined' || window === window.parent) return platformOrigin
  const ancestors = window.location.ancestorOrigins
  if (ancestors && ancestors.length > 0) {
    platformOrigin = ancestors[0]
  } else {
    // Firefox has no ancestorOrigins; the referrer of the framed page is the platform.
    try {
      platformOrigin = document.referrer ? new URL(document.referrer).origin : null
    } catch {
      platformOrigin = null
    }
  }
  return platformOrigin
}

/**
 * True when the app runs inside a platform frame (a menu entry, an asset tab).
 * Use it to pick between the bridge and the app's own router:
 *   isEmbedded() ? navigateToAgentPage(path) : navigate(path)
 */
export function isEmbedded() {
  return getPlatformOrigin() !== null
}

function listen() {
  if (listening) return
  listening = true
  window.addEventListener('message', (event) => {
    if (event.origin !== platformOrigin) return
    const data = event.data
    if (!data || data.source !== PLATFORM_SOURCE || data.version !== PROTOCOL_VERSION) return
    const entry = pending.get(data.id)
    if (!entry) return
    pending.delete(data.id)
    clearTimeout(entry.timer)
    if (data.ok) entry.resolve(true)
    else entry.reject(new SntBridgeError(data.error?.code || 'unknown', data.error?.message || 'Unknown error'))
  })
}

function send(request) {
  const origin = getPlatformOrigin()
  if (!origin) {
    return Promise.reject(new SntBridgeError('not_embedded', 'Not running inside the Sensolus platform'))
  }
  listen()
  const id = `snt-${Date.now().toString(36)}-${++counter}`
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id)
      reject(new SntBridgeError('timeout', 'The platform did not answer'))
    }, TIMEOUT_MS)
    pending.set(id, { resolve, reject, timer })
    // Never '*': only the platform's own origin may receive the request.
    window.parent.postMessage({ source: AGENT_SOURCE, version: PROTOCOL_VERSION, id, request }, origin)
  })
}

const navigate = (target, payload) => send({ type: 'navigate', target, payload })

/**
 * Open an asset's page in the platform. `view`: 'details' (default) or
 * 'settings'. `tab`: the tab to open, as the platform's `tabActive` (e.g. an
 * agent's asset tab: agentAssetTabId(agentName, tabId)). `not_found` when the
 * user cannot see the asset.
 */
export function navigateToDevice(serial, { view, tab } = {}) {
  return navigate('device', { serial, ...(view ? { view } : {}), ...(tab ? { tab } : {}) })
}

/** Open a geozone's page in the platform, optionally on one of its tabs. */
export function navigateToGeozone(id, { tab } = {}) {
  return navigate('geozone', { id, ...(tab ? { tab } : {}) })
}

/** Open an organisation's dashboard in the platform. */
export function navigateToOrganisation(id) {
  return navigate('organisation', { id })
}

/**
 * Open another page of this app inside the platform, with a platform URL that
 * survives a reload, a bookmark and Back. Only this app's own pages: the
 * platform takes the app from the frame that sent the message.
 *
 * `path`: one leading /, no #, .., backslash or whitespace, at most 512
 * characters; otherwise `invalid_payload`. `entry`: the id of the menu entry
 * (sensolus-app.yaml, menu.entries) to show as active; without it, the entry
 * whose path `path` starts with.
 */
export function navigateToAgentPage(path, { entry } = {}) {
  return navigate('agent', { path, ...(entry ? { entry } : {}) })
}

/**
 * Reload the platform page, e.g. after changing something it draws around the
 * app (the organisation's branding). It answers first, then reloads, taking
 * this app's frame with it. Platforms older than 6.2.0 answer unsupported_type.
 */
export function reloadPlatform() {
  return send({ type: 'reload' })
}

/**
 * The platform's id for one of an agent's asset tabs (sensolus-app.yaml,
 * assetTabs), to pass as navigateToDevice's `tab`: agent-<agent name>-<tab id>,
 * where the agent name is the app's name in the platform.
 */
export function agentAssetTabId(agentName, tabId) {
  return `agent-${agentName}-${tabId}`
}
