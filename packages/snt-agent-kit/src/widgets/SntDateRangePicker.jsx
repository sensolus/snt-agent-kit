import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLocale, formatShortDate } from '../i18n'
import { formatDate } from '../i18n/formatters'
import { SntButton } from './SntButton'

// Behaviour mirrors the platform's time selector (DateRangeWidget.tsx in
// stickntrack-react, STIC-16774): mode buttons first, then ‹ date › and the
// back-to-today button; "..." holds the presets and "Custom range". Keep the
// two in step.

const MS_MINUTE = 60000
const MS_HOUR = 3600000
const MS_DAY = 86400000

function startOfDay(d) {
  const x = new Date(d)
  x.setHours(0, 0, 0, 0)
  return x
}
function endOfDay(d) {
  const x = new Date(d)
  x.setHours(23, 59, 59, 999)
  return x
}
function startOfMonth(d) {
  return new Date(d.getFullYear(), d.getMonth(), 1)
}
function endOfMonth(d) {
  return endOfDay(new Date(d.getFullYear(), d.getMonth() + 1, 0))
}
function startOfYear(d) {
  return new Date(d.getFullYear(), 0, 1)
}
function endOfYear(d) {
  return endOfDay(new Date(d.getFullYear(), 11, 31))
}
function addDays(d, n) {
  const x = new Date(d)
  x.setDate(x.getDate() + n)
  return x
}
function addMonths(d, n) {
  const x = new Date(d.getFullYear(), d.getMonth() + n, d.getDate())
  x.setHours(0, 0, 0, 0)
  return x
}
function sameDay(a, b) {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  )
}
function clampDate(d, min, max) {
  if (min && d < min) return new Date(min)
  if (max && d > max) return new Date(max)
  return d
}
/** Calendar days the range touches (DST-safe): 1 for a single day. */
function dayCount(start, end) {
  return Math.round((startOfDay(end) - startOfDay(start)) / MS_DAY) + 1
}
function toTimeStr(d) {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}
function withTime(date, timeStr, seconds = 0, ms = 0) {
  const [h, m] = (timeStr || '00:00').split(':').map((n) => parseInt(n, 10) || 0)
  const x = new Date(date)
  x.setHours(h, m, seconds, ms)
  return x
}

const WEEKDAY_INDEX = {
  SUNDAY: 0, MONDAY: 1, TUESDAY: 2, WEDNESDAY: 3, THURSDAY: 4, FRIDAY: 5, SATURDAY: 6,
}

/** "MONDAY"/"SUNDAY"/… or a number (0 = Sunday, like the platform) → 0..6. */
function weekStartIndex(weekStart) {
  if (typeof weekStart === 'number' && Number.isFinite(weekStart)) {
    return ((Math.trunc(weekStart) % 7) + 7) % 7
  }
  const idx = WEEKDAY_INDEX[String(weekStart || '').toUpperCase()]
  return idx ?? 1
}

/** Start of week containing d, given week start index (0..6, Sun=0). */
function startOfWeek(d, weekStartIdx) {
  const x = startOfDay(d)
  const diff = (x.getDay() - weekStartIdx + 7) % 7
  return addDays(x, -diff)
}

/** The calendar day / week / month / year holding `anchor`. */
function periodAround(mode, anchor, weekStartIdx) {
  if (mode === 'week') {
    const s = startOfWeek(anchor, weekStartIdx)
    return { start: s, end: endOfDay(addDays(s, 6)) }
  }
  if (mode === 'month') return { start: startOfMonth(anchor), end: endOfMonth(anchor) }
  if (mode === 'year') return { start: startOfYear(anchor), end: endOfYear(anchor) }
  return { start: startOfDay(anchor), end: endOfDay(anchor) }
}

/**
 * Snap a value ({start,end}) to the canonical range for the given mode.
 * Returns { start: Date, end: Date }.
 */
function snapToMode(mode, ref, weekStartIdx, enableTime = false) {
  if (mode === 'day' || mode === 'week' || mode === 'month' || mode === 'year') {
    return periodAround(mode, ref.start, weekStartIdx)
  }
  if (mode === 'hour') {
    const end = new Date(ref.end || ref.start)
    return { start: new Date(end.getTime() - MS_HOUR), end }
  }
  // custom
  const end = ref.end || ref.start
  if (enableTime) return { start: new Date(ref.start), end: new Date(end) }
  return { start: startOfDay(ref.start), end: endOfDay(end) }
}

/** The range one step before (dir = -1) or after (dir = +1) the value. */
function shiftRange(mode, value, dir, weekStartIdx, enableTime = false) {
  const { start, end } = value
  if (mode === 'day') return periodAround('day', addDays(start, dir), weekStartIdx)
  if (mode === 'week') {
    const s = startOfDay(addDays(start, 7 * dir))
    return { start: s, end: endOfDay(addDays(s, 6)) }
  }
  if (mode === 'month') {
    return periodAround('month', new Date(start.getFullYear(), start.getMonth() + dir, 1), weekStartIdx)
  }
  if (mode === 'year') {
    return periodAround('year', new Date(start.getFullYear() + dir, 0, 1), weekStartIdx)
  }
  if (mode === 'hour') {
    return { start: new Date(start.getTime() + dir * MS_HOUR), end: new Date(end.getTime() + dir * MS_HOUR) }
  }
  // custom: a range under a day (only with time) steps by its own length,
  // anything longer by the number of calendar days it covers
  const span = end - start
  if (enableTime && span < MS_DAY) {
    return { start: new Date(start.getTime() + dir * span), end: new Date(end.getTime() + dir * span) }
  }
  const days = dayCount(start, end)
  return { start: addDays(start, days * dir), end: addDays(end, days * dir) }
}

/** Returns the 6×7 grid of dates for the month panel containing `viewDate`. */
function buildMonthGrid(viewDate, weekStartIdx) {
  const first = startOfMonth(viewDate)
  const gridStart = startOfWeek(first, weekStartIdx)
  const cells = []
  for (let i = 0; i < 42; i++) cells.push(addDays(gridStart, i))
  return cells
}

function getWeekdayLabels(intlLocale, weekStartIdx) {
  const fmt = new Intl.DateTimeFormat(intlLocale, { weekday: 'short' })
  // Use a known week containing 2023-01-01 (Sunday) so we can map by getDay()
  const base = new Date(2023, 0, 1) // Sunday
  const labels = []
  for (let i = 0; i < 7; i++) {
    const d = addDays(base, (weekStartIdx + i) % 7)
    const lbl = fmt.format(d)
    // Trim trailing dot and limit to 2 chars (Mo, Tu, We, ...)
    labels.push(lbl.replace(/\.$/, '').slice(0, 2))
  }
  return labels
}

function formatMonthYear(d, intlLocale) {
  return new Intl.DateTimeFormat(intlLocale, { month: 'long', year: 'numeric' }).format(d)
}
function formatMonthShort(d, intlLocale) {
  return new Intl.DateTimeFormat(intlLocale, { month: 'short' }).format(d)
}

function ChevronLeft() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
      <path
        d="M10 4l-4 4 4 4"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}
function ChevronRight() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
      <path
        d="M6 4l4 4-4 4"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}
/** Back to today: a counter-clockwise arrow, like the platform's SntResetIcon. */
function ResetIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M4 4v6h6"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M5.3 15a8 8 0 1 0 1.6-8.4L4 10"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

const BUILT_IN_MODES = ['day', 'week', 'month', 'year', 'hour', 'custom']
const DEFAULT_MODES = ['day', 'week', 'month', 'custom']
/** Calendar periods a custom range snaps into when it covers exactly one. */
const PERIOD_MODES = ['day', 'month', 'year']

/**
 * Presets of the "..." menu when `presets` isn't passed — the platform's list.
 * Presets that already have a button in the group are left out of the menu.
 */
export const DEFAULT_MENU_PRESETS = [
  'today',
  'yesterday',
  'last_7d',
  'last_30d',
  'last_90d',
  'this_month',
  'last_month',
]

function isBuiltInMode(k) { return BUILT_IN_MODES.includes(k) }
function isPresetKey(k, customPresets = null) {
  return DATE_RANGE_PRESETS.includes(k) || !!(customPresets && customPresets[k])
}

function choiceLabel(t, k, customPresets = null) {
  if (customPresets && customPresets[k]) return customPresets[k].label ?? k
  if (isBuiltInMode(k)) return t(`dateRange.mode.${k}`)
  return t(`dateRange.preset.${k}`)
}

/**
 * Catalog of supported relative-period preset keys. Use them as buttons (in
 * `modes`) or as entries of the "..." menu (`presets`).
 */
export const DATE_RANGE_PRESETS = [
  // Minutes / hours back from now (pair with enableTime)
  'last_5m',
  'last_15m',
  'last_30m',
  'last_1h',
  'last_3h',
  'last_6h',
  'last_12h',
  'last_24h',
  'last_48h',
  // Whole days: today and the N-1 days before
  'last_7d',
  'last_14d',
  'last_30d',
  'last_60d',
  'last_90d',
  'last_180d',
  'last_365d',
  'today',
  'yesterday',
  'this_week',
  'last_week',
  'this_month',
  'last_month',
  // Finance / period presets (rolling, anchored to "now")
  'last_3_months',
  'last_6_months',
  'last_12_months',
  'last_24_months',
  'last_36_months',
  'this_quarter',
  'previous_quarter',
  'this_year',
  'last_year',
  'all_time',
  // Future-inclusive presets
  'next_3_months',
  'next_6_months',
  'next_12_months',
  'next_quarter',
  'rolling_12_months',
]

const LAST_MINUTES = {
  last_5m: 5,
  last_15m: 15,
  last_30m: 30,
  last_1h: 60,
  last_3h: 3 * 60,
  last_6h: 6 * 60,
  last_12h: 12 * 60,
  last_24h: 24 * 60,
  last_48h: 48 * 60,
}

const LAST_DAYS = {
  last_7d: 7,
  last_14d: 14,
  last_30d: 30,
  last_60d: 60,
  last_90d: 90,
  last_180d: 180,
  last_365d: 365,
}

/**
 * Compute the { start, end } JS Dates for a preset key, anchored to `now`.
 * Returns null for unknown keys. Named-period presets ("today", "this_week", ...)
 * honour the supplied `weekStart` ('MONDAY' | 'SUNDAY', or 0..6 with 0 = Sunday).
 *
 * "Last N days" presets cover whole calendar days — today and the N-1 days
 * before — like the platform.
 */
export function getPresetRange(key, now = new Date(), weekStart = 'MONDAY', customPresets = null) {
  const weekStartIdx = weekStartIndex(weekStart)
  // Consumer-defined presets take precedence over the built-in catalog.
  if (customPresets && customPresets[key] && typeof customPresets[key].getRange === 'function') {
    const r = customPresets[key].getRange(now)
    return r ? { start: new Date(r.start), end: new Date(r.end) } : null
  }
  if (LAST_MINUTES[key]) {
    return { start: new Date(now.getTime() - LAST_MINUTES[key] * MS_MINUTE), end: new Date(now) }
  }
  if (LAST_DAYS[key]) {
    return { start: startOfDay(addDays(now, -(LAST_DAYS[key] - 1))), end: endOfDay(now) }
  }
  if (key === 'today') return { start: startOfDay(now), end: endOfDay(now) }
  if (key === 'yesterday') {
    const y = addDays(now, -1)
    return { start: startOfDay(y), end: endOfDay(y) }
  }
  if (key === 'this_week') return periodAround('week', now, weekStartIdx)
  if (key === 'last_week') return periodAround('week', addDays(now, -7), weekStartIdx)
  if (key === 'this_month') return periodAround('month', now, weekStartIdx)
  if (key === 'last_month') {
    return periodAround('month', new Date(now.getFullYear(), now.getMonth() - 1, 1), weekStartIdx)
  }
  // --- Finance / period presets ---
  // Rolling "last N months": N months back from today through today.
  if (key === 'last_3_months') return { start: startOfDay(addMonths(now, -3)), end: endOfDay(now) }
  if (key === 'last_6_months') return { start: startOfDay(addMonths(now, -6)), end: endOfDay(now) }
  if (key === 'last_12_months') return { start: startOfDay(addMonths(now, -12)), end: endOfDay(now) }
  if (key === 'last_24_months') return { start: startOfDay(addMonths(now, -24)), end: endOfDay(now) }
  if (key === 'last_36_months') return { start: startOfDay(addMonths(now, -36)), end: endOfDay(now) }
  if (key === 'this_year') return { start: startOfYear(now), end: endOfDay(now) }
  if (key === 'last_year') return periodAround('year', new Date(now.getFullYear() - 1, 0, 1), weekStartIdx)
  if (key === 'all_time') return { start: startOfDay(new Date(2015, 0, 1)), end: endOfDay(now) }
  if (key === 'this_quarter') {
    const q = Math.floor(now.getMonth() / 3)
    return {
      start: new Date(now.getFullYear(), q * 3, 1),
      end: endOfDay(new Date(now.getFullYear(), q * 3 + 3, 0)),
    }
  }
  if (key === 'previous_quarter') {
    const q = Math.floor(now.getMonth() / 3)
    return {
      start: new Date(now.getFullYear(), (q - 1) * 3, 1),
      end: endOfDay(new Date(now.getFullYear(), q * 3, 0)),
    }
  }
  if (key === 'next_quarter') {
    const q = Math.floor(now.getMonth() / 3)
    return {
      start: new Date(now.getFullYear(), (q + 1) * 3, 1),
      end: endOfDay(new Date(now.getFullYear(), (q + 2) * 3, 0)),
    }
  }
  // Future-inclusive: today through N months forward.
  if (key === 'next_3_months') return { start: startOfDay(now), end: endOfDay(addMonths(now, 3)) }
  if (key === 'next_6_months') return { start: startOfDay(now), end: endOfDay(addMonths(now, 6)) }
  if (key === 'next_12_months') return { start: startOfDay(now), end: endOfDay(addMonths(now, 12)) }
  // Centered rolling window: 6 months back through 6 months forward.
  if (key === 'rolling_12_months') return { start: startOfDay(addMonths(now, -6)), end: endOfDay(addMonths(now, 6)) }
  return null
}

/** Match current value to a preset key within ±5 min tolerance. Null if none match. */
function detectActivePreset(value, presetKeys, weekStartIdx, customPresets = null) {
  if (!value?.start || !value?.end) return null
  const now = new Date()
  const tol = 5 * MS_MINUTE
  const vs = value.start.getTime()
  const ve = value.end.getTime()
  for (const k of presetKeys) {
    const r = getPresetRange(k, now, weekStartIdx, customPresets)
    if (!r) continue
    if (Math.abs(r.start.getTime() - vs) < tol && Math.abs(r.end.getTime() - ve) < tol) return k
  }
  return null
}

/**
 * A range that covers exactly one calendar day, month or year ("Yesterday",
 * "Last month", or picked by hand) is shown in that mode — so it reads
 * "Oct 2026" and the arrows step by that period — when its button is shown.
 */
function calendarPeriodMode(start, end, shownModes, weekStartIdx) {
  for (const mode of PERIOD_MODES) {
    if (!shownModes.includes(mode)) continue
    const p = periodAround(mode, start, weekStartIdx)
    if (Math.abs(p.start - start) < MS_MINUTE && Math.abs(p.end - end) < MS_MINUTE) return mode
  }
  return null
}

// The picker's days are browser-local (startOfDay & co.), so the label is
// formatted in the browser's zone too: formatting in another zone (the
// user's `timezone`) showed "25 Nov - 2 Dec" for the last 7 days.
function displayText(value, intlLocale, enableTime) {
  const timezone = undefined
  if (!value?.start) return ''
  const s = value.start
  const e = value.end || value.start
  const dateTime = (d) =>
    formatDate(d, intlLocale, timezone, {
      day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
    })
  const time = (d) => formatDate(d, intlLocale, timezone, { hour: '2-digit', minute: '2-digit' })
  if (value.viewMode === 'day') return formatShortDate(s, intlLocale, timezone)
  if (value.viewMode === 'month') {
    return formatDate(s, intlLocale, timezone, { month: 'short', year: 'numeric' })
  }
  if (value.viewMode === 'year') return formatDate(s, intlLocale, timezone, { year: 'numeric' })
  if (value.viewMode === 'hour' || (enableTime && value.viewMode === 'custom')) {
    return sameDay(s, e) ? `${dateTime(s)} - ${time(e)}` : `${dateTime(s)} - ${dateTime(e)}`
  }
  // week | custom
  return `${formatShortDate(s, intlLocale, timezone)} - ${formatShortDate(e, intlLocale, timezone)}`
}

/**
 * SntDateRangePicker - the Sensolus platform's time selector.
 *
 * Layout: [mode buttons] [‹ date › ⟲]. A "Last 7 days" button sits before Week
 * wherever Week is shown. "..." (the `custom` mode) opens a menu with the
 * presets and "Custom range", which opens two calendars with Apply / Cancel.
 *
 * Props
 *  - value: { viewMode: 'day'|'week'|'month'|'year'|'hour'|'custom', start: Date, end: Date }
 *  - onChange: (value) => void
 *  - modes: the buttons of the segmented group, in input order. Default
 *           ['day', 'week', 'month', 'custom']. Each entry is a built-in mode
 *           ('day'|'week'|'month'|'year'|'hour'|'custom'), any key from
 *           DATE_RANGE_PRESETS (e.g. 'last_30d', 'this_quarter'), or a key from
 *           `customPresets`. 'custom' renders as the "..." menu and is always
 *           last. When 'week' is present, 'last_7d' is added right before it
 *           unless `modes` already holds it. Pass [] to hide the group.
 *  - presets: the presets of the "..." menu (keys from DATE_RANGE_PRESETS or
 *           `customPresets`). Default DEFAULT_MENU_PRESETS: Today, Yesterday,
 *           Last 7/30/90 days, This month, Last month. Presets that already
 *           have a button are left out. Pass [] for only "Custom range".
 *  - customPresets: consumer-defined presets not in the built-in catalog, as a map
 *           { key: { label: string, getRange: (now: Date) => { start: Date, end: Date } } }.
 *           Selecting a preset emits { viewMode: 'custom', start, end } — or
 *           'day' / 'month' / 'year' when it covers exactly one and that button
 *           is shown — and is NOT clamped to minDate/maxDate, so
 *           future-inclusive presets resolve in full.
 *  - enableTime: custom ranges carry a time of day (time inputs in the
 *           calendar, times in the label); a range under a day steps by its
 *           own length. Pairs with the minute/hour presets (last_15m, last_24h, …).
 *  - minDate, maxDate: optional JS Dates clamping navigation and manual
 *           selection. maxDate defaults to the end of today; pass null for none.
 *  - weekStart: 'MONDAY' | 'SUNDAY' (or 0..6, 0 = Sunday) — overrides the
 *           locale's first day of the week
 *  - disabled: hides the mode buttons and disables the navigation
 *  - hideNav: hide the ‹ [date] › navigation block entirely
 *  - navigable: when false, the period is shown as a static, slightly bolder
 *           label — no arrows and no calendar on click. The mode buttons
 *           still drive the range. Ignored when hideNav is true.
 *  - direction: 'horizontal' (default) lays the mode buttons and the nav out
 *           in a row; 'vertical' stacks the nav above the mode group and lets
 *           the mode buttons wrap as standalone chips — suited to a column of
 *           filters in a sidebar.
 */
export function SntDateRangePicker({
  value,
  onChange,
  modes = DEFAULT_MODES,
  presets = DEFAULT_MENU_PRESETS,
  customPresets = null,
  enableTime = false,
  minDate,
  maxDate = endOfDay(new Date()),
  weekStart,
  disabled = false,
  hideNav = false,
  navigable = true,
  direction = 'horizontal',
}) {
  const { t, intlLocale, firstDayOfWeek } = useLocale()
  const weekStartIdx = weekStartIndex(weekStart ?? firstDayOfWeek)
  // null | 'single' (day/week/month/year calendar) | 'range' (two calendars)
  const [open, setOpen] = useState(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [viewDate, setViewDate] = useState(() => value?.start || new Date())
  const [draft, setDraft] = useState({ start: null, end: null })
  const [draftTimes, setDraftTimes] = useState({ start: '00:00', end: '23:59' })
  const [hoverDate, setHoverDate] = useState(null)
  const [popoverPos, setPopoverPos] = useState({ top: 0, left: 0, tail: 44 })
  const [menuPos, setMenuPos] = useState({ top: 0, left: 0 })
  const rootRef = useRef(null)
  const displayRef = useRef(null)
  const popoverRef = useRef(null)
  const modesRef = useRef(null)
  const moreRef = useRef(null)
  const menuRef = useRef(null)
  // The preset last picked, so its button stays lit while the value is the
  // range it gave — also for ranges that end "now" and drift past detection.
  const lastPickRef = useRef(null)

  const weekdayLabels = useMemo(
    () => getWeekdayLabels(intlLocale, weekStartIdx),
    [intlLocale, weekStartIdx],
  )

  // Position the calendar under the date display (or under the mode group
  // when there is no display, e.g. navigable={false}), kept on screen.
  useLayoutEffect(() => {
    if (!open) return
    const anchorEl = displayRef.current || modesRef.current
    if (!anchorEl) return
    const updatePos = () => {
      const r = anchorEl.getBoundingClientRect()
      const w = popoverRef.current?.offsetWidth || 280
      const maxLeft = Math.max(8, window.innerWidth - w - 8)
      const left = Math.min(Math.max(8, r.left), maxLeft)
      const tail = Math.min(Math.max(12, r.left + Math.min(r.width / 2, 44) - left), w - 24)
      setPopoverPos({ top: r.bottom + 8, left, tail })
    }
    updatePos()
    window.addEventListener('scroll', updatePos, true)
    window.addEventListener('resize', updatePos)
    return () => {
      window.removeEventListener('scroll', updatePos, true)
      window.removeEventListener('resize', updatePos)
    }
  }, [open])

  useLayoutEffect(() => {
    if (!menuOpen || !moreRef.current) return
    const updatePos = () => {
      const r = moreRef.current.getBoundingClientRect()
      const w = menuRef.current?.offsetWidth || 200
      const left = Math.min(Math.max(8, r.left), Math.max(8, window.innerWidth - w - 8))
      setMenuPos({ top: r.bottom + 4, left })
    }
    updatePos()
    window.addEventListener('scroll', updatePos, true)
    window.addEventListener('resize', updatePos)
    return () => {
      window.removeEventListener('scroll', updatePos, true)
      window.removeEventListener('resize', updatePos)
    }
  }, [menuOpen])

  // Close the calendar / menu on an outside click or Escape (the portaled
  // popover and menu count as inside)
  useEffect(() => {
    if (!open && !menuOpen) return
    const close = () => {
      setOpen(null)
      setMenuOpen(false)
      setHoverDate(null)
    }
    function onDocClick(e) {
      const inside = [rootRef, popoverRef, menuRef].some(
        (ref) => ref.current && ref.current.contains(e.target),
      )
      if (!inside) close()
    }
    function onKey(e) {
      if (e.key === 'Escape') close()
    }
    document.addEventListener('mousedown', onDocClick)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDocClick)
      document.removeEventListener('keydown', onKey)
    }
  }, [open, menuOpen])

  if (!value) return null

  const minBound = minDate ? startOfDay(minDate) : null
  const maxBound = maxDate ? endOfDay(maxDate) : null
  const viewMode = value.viewMode
  const vStart = value.start
  const vEnd = value.end || value.start

  const emit = (next, { clamp = true } = {}) => {
    const start = clamp ? clampDate(next.start, minBound, maxBound) : next.start
    const end = clamp ? clampDate(next.end, minBound, maxBound) : next.end
    onChange?.({ viewMode: next.viewMode ?? viewMode, start, end })
  }

  // --- the button group -----------------------------------------------------
  const validChoices = modes.filter((k) => isBuiltInMode(k) || isPresetKey(k, customPresets))
  const ordered = validChoices.filter((k) => k !== 'custom')
  // "Last 7 days" sits before Week wherever Week is shown: what most people
  // mean by a week, next to the calendar week
  const weekIdx = ordered.indexOf('week')
  if (weekIdx >= 0 && !ordered.includes('last_7d')) ordered.splice(weekIdx, 0, 'last_7d')
  const choices = [...ordered, ...(validChoices.includes('custom') ? ['custom'] : [])]
  const presetKeysInGroup = choices.filter((k) => isPresetKey(k, customPresets))

  let activeKey = null
  if (viewMode !== 'custom' && choices.includes(viewMode)) {
    activeKey = viewMode
  } else {
    const lp = lastPickRef.current
    if (
      lp && presetKeysInGroup.includes(lp.key) &&
      lp.start.getTime() === vStart.getTime() && lp.end.getTime() === vEnd.getTime()
    ) {
      activeKey = lp.key
    } else if (presetKeysInGroup.length > 0) {
      activeKey = detectActivePreset(value, presetKeysInGroup, weekStartIdx, customPresets)
    }
    if (!activeKey && viewMode === 'custom') activeKey = 'custom'
  }

  // The "..." menu: the presets, without those that already have a button
  const menuPresets = (presets || []).filter(
    (k) => isPresetKey(k, customPresets) && !choices.includes(k),
  )

  const presetRange = (key) => {
    const now = new Date()
    const r = getPresetRange(key, now, weekStartIdx, customPresets)
    // With time, "Last 7 days" runs up to now, like the platform
    if (r && enableTime && key === 'last_7d') r.end = now
    return r
  }

  const pickPreset = (key) => {
    const r = presetRange(key)
    setMenuOpen(false)
    setOpen(null)
    if (!r) return
    lastPickRef.current = { key, start: r.start, end: r.end }
    const mode = calendarPeriodMode(r.start, r.end, choices, weekStartIdx) || 'custom'
    // Presets are deliberate selections — don't clamp them to maxDate, so
    // future-inclusive presets (next_*, rolling_12_months) resolve in full.
    emit({ viewMode: mode, start: r.start, end: r.end }, { clamp: false })
  }

  const now = new Date()
  const containsNow = vStart <= now && now <= vEnd

  const switchMode = (key) => {
    if (key === viewMode) return
    lastPickRef.current = null
    // Leaving a range that holds now lands on the period holding now (Week →
    // Day gives today, not Monday); otherwise on the one holding the start.
    const anchor = containsNow ? now : vStart
    if (key === 'hour') {
      const end = containsNow ? now : new Date(vStart.getTime() + MS_HOUR)
      emit({ viewMode: 'hour', start: new Date(end.getTime() - MS_HOUR), end })
      return
    }
    emit({ viewMode: key, ...periodAround(key, anchor, weekStartIdx) })
  }

  const openRange = (range) => {
    const s = range.start
    const e = range.end || range.start
    let left = startOfMonth(s)
    // Keep the right-hand month from lying wholly past maxDate
    if (maxBound && left.getFullYear() === maxBound.getFullYear() && left.getMonth() === maxBound.getMonth()) {
      left = addMonths(left, -1)
    }
    setViewDate(left)
    setDraft({ start: startOfDay(s), end: startOfDay(e) })
    setDraftTimes({ start: toTimeStr(s), end: toTimeStr(e) })
    setHoverDate(null)
    setMenuOpen(false)
    setOpen('range')
  }

  // "Custom range" of the "..." menu: keep the range on screen, open the
  // calendars — also when already in custom
  const onCustomRange = () => {
    if (viewMode !== 'custom') {
      const snapped = snapToMode('custom', { start: vStart, end: vEnd }, weekStartIdx, enableTime)
      lastPickRef.current = null
      emit({ viewMode: 'custom', ...snapped })
      openRange(snapped)
    } else {
      openRange({ start: vStart, end: vEnd })
    }
  }

  const onChoiceClick = (key) => {
    if (disabled) return
    if (key === 'custom') {
      setOpen(null)
      setMenuOpen((o) => !o)
      return
    }
    setMenuOpen(false)
    setOpen(null)
    if (isPresetKey(key, customPresets)) {
      pickPreset(key)
      return
    }
    switchMode(key)
  }

  // --- ‹ date › and back to today ------------------------------------------
  const timed = enableTime || viewMode === 'hour'
  const prevRange = shiftRange(viewMode, { start: vStart, end: vEnd }, -1, weekStartIdx, enableTime)
  const nextRange = shiftRange(viewMode, { start: vStart, end: vEnd }, +1, weekStartIdx, enableTime)
  let prevDisabled = disabled
  let nextDisabled = disabled
  if (!disabled) {
    if (timed) {
      prevDisabled = !!(minDate && prevRange.start < minDate)
      nextDisabled = !!(maxDate && nextRange.start > maxDate)
    } else {
      prevDisabled = !!(minBound && minBound >= vStart)
      nextDisabled = !!(maxDate && startOfDay(maxDate) <= vEnd)
    }
  }

  const onStep = (dir) => {
    if (dir < 0 ? prevDisabled : nextDisabled) return
    setOpen(null)
    emit({ viewMode, ...(dir < 0 ? prevRange : nextRange) })
  }

  // Back to the period that holds now: today, this week, this month, this
  // year, the last hour; a custom range keeps its length and ends today
  const onToday = () => {
    if (disabled || containsNow) return
    const t0 = new Date()
    lastPickRef.current = null
    let next
    if (viewMode === 'hour') {
      next = { start: new Date(t0.getTime() - MS_HOUR), end: t0 }
    } else if (viewMode === 'custom') {
      if (enableTime) {
        next = { start: new Date(t0.getTime() - (vEnd - vStart)), end: t0 }
      } else {
        next = { start: startOfDay(addDays(t0, -(dayCount(vStart, vEnd) - 1))), end: endOfDay(t0) }
      }
    } else {
      next = periodAround(viewMode, t0, weekStartIdx)
    }
    emit({ viewMode, ...next })
  }

  const onDisplayClick = () => {
    if (disabled) return
    if (open) {
      setOpen(null)
      return
    }
    setMenuOpen(false)
    if (viewMode === 'custom' || viewMode === 'hour') {
      openRange({ start: vStart, end: vEnd })
      return
    }
    setViewDate(vStart)
    setOpen('single')
  }

  // --- calendar handlers ----------------------------------------------------
  const pickPeriod = (mode, date) => {
    lastPickRef.current = null
    emit({ viewMode: mode, ...periodAround(mode, date, weekStartIdx) })
    setOpen(null)
  }

  // "Today" under the single calendar: today in the current mode
  const onCalendarToday = () => pickPeriod(viewMode, new Date())

  const onRangeDayClick = (date) => {
    const d = startOfDay(date)
    if (!draft.start || draft.end) {
      setDraft({ start: d, end: null })
      return
    }
    setDraft(d < draft.start ? { start: d, end: draft.start } : { start: draft.start, end: d })
    setHoverDate(null)
  }

  const onApply = () => {
    if (!draft.start || !draft.end) return
    let start
    let end
    if (timed) {
      start = withTime(draft.start, draftTimes.start)
      end = withTime(draft.end, draftTimes.end, 59, 999)
      if (end < start) end = new Date(start)
    } else {
      start = startOfDay(draft.start)
      end = endOfDay(draft.end)
    }
    lastPickRef.current = null
    const mode = viewMode === 'custom'
      ? calendarPeriodMode(start, end, choices, weekStartIdx) || 'custom'
      : viewMode
    emit({ viewMode: mode, start, end })
    setOpen(null)
  }

  const isOutOfBounds = (d) =>
    (minBound && endOfDay(d) < minBound) || (maxBound && startOfDay(d) > maxBound)

  // Selection highlighted in the calendars
  let selStart = startOfDay(vStart)
  let selEnd = startOfDay(vEnd)
  if (open === 'range') {
    selStart = draft.start
    selEnd = draft.end
    if (draft.start && !draft.end) {
      const other = hoverDate ? startOfDay(hoverDate) : draft.start
      selStart = other < draft.start ? other : draft.start
      selEnd = other < draft.start ? draft.start : other
    }
  }

  const renderMonth = (monthDate, { prev = true, next = true, onDayClick, hoverable = false } = {}) => (
    <div className="snt-drp-calendar">
      <div className="snt-drp-popover-header">
        <button
          type="button"
          className="snt-drp-month-nav"
          onClick={() => setViewDate(addMonths(viewDate, -1))}
          aria-label={t('dateRange.prevMonth')}
          style={prev ? undefined : { visibility: 'hidden' }}
        >
          <ChevronLeft />
        </button>
        <span className="snt-drp-month-title">{formatMonthYear(monthDate, intlLocale)}</span>
        <button
          type="button"
          className="snt-drp-month-nav"
          onClick={() => setViewDate(addMonths(viewDate, 1))}
          aria-label={t('dateRange.nextMonth')}
          style={next ? undefined : { visibility: 'hidden' }}
        >
          <ChevronRight />
        </button>
      </div>
      <div className="snt-drp-weekdays">
        {weekdayLabels.map((w, i) => (
          <span key={i} className="snt-drp-weekday">{w}</span>
        ))}
      </div>
      <div className="snt-drp-days">
        {buildMonthGrid(monthDate, weekStartIdx).map((d) => {
          const inMonth = d.getMonth() === monthDate.getMonth()
          const out = isOutOfBounds(d)
          // Two months side by side: the days spilling over from the next or
          // previous month would repeat the selection, so leave them plain
          const marks = inMonth || open !== 'range'
          const inSelection = !!(marks && selStart && selEnd && d >= selStart && d <= selEnd)
          const isRangeStart = !!(marks && selStart && sameDay(d, selStart))
          const isRangeEnd = !!(marks && selEnd && sameDay(d, selEnd))
          const cls = [
            'snt-drp-day',
            inMonth ? '' : 'out-of-month',
            inSelection ? 'in-range' : '',
            isRangeStart ? 'range-start' : '',
            isRangeEnd ? 'range-end' : '',
            isRangeStart && isRangeEnd ? 'range-single' : '',
            sameDay(d, now) ? 'today' : '',
            out ? 'disabled' : '',
          ].filter(Boolean).join(' ')
          return (
            <button
              key={d.toISOString()}
              type="button"
              className={cls}
              onClick={() => !out && onDayClick(d)}
              onMouseEnter={hoverable ? () => setHoverDate(d) : undefined}
              disabled={out}
            >
              {d.getDate()}
            </button>
          )
        })}
      </div>
    </div>
  )

  const renderSinglePopover = () => {
    if (viewMode === 'month') {
      const year = viewDate.getFullYear()
      return (
        <>
          <div className="snt-drp-popover-header">
            <button
              type="button"
              className="snt-drp-month-nav"
              onClick={() => setViewDate(new Date(year - 1, 0, 1))}
              aria-label={t('dateRange.prevYear')}
            >
              <ChevronLeft />
            </button>
            <span className="snt-drp-month-title">{year}</span>
            <button
              type="button"
              className="snt-drp-month-nav"
              onClick={() => setViewDate(new Date(year + 1, 0, 1))}
              aria-label={t('dateRange.nextYear')}
            >
              <ChevronRight />
            </button>
          </div>
          <div className="snt-drp-months">
            {Array.from({ length: 12 }, (_, i) => {
              const monthStart = new Date(year, i, 1)
              const out =
                (minBound && endOfMonth(monthStart) < minBound) || (maxBound && monthStart > maxBound)
              const isActive = vStart.getFullYear() === year && vStart.getMonth() === i
              return (
                <button
                  key={i}
                  type="button"
                  className={`snt-drp-month-cell${isActive ? ' active' : ''}`}
                  onClick={() => pickPeriod('month', monthStart)}
                  disabled={out}
                >
                  {formatMonthShort(monthStart, intlLocale)}
                </button>
              )
            })}
          </div>
        </>
      )
    }
    if (viewMode === 'year') {
      const blockStart = Math.floor(viewDate.getFullYear() / 12) * 12
      return (
        <>
          <div className="snt-drp-popover-header">
            <button
              type="button"
              className="snt-drp-month-nav"
              onClick={() => setViewDate(new Date(blockStart - 12, 0, 1))}
              aria-label={t('dateRange.prevYears')}
            >
              <ChevronLeft />
            </button>
            <span className="snt-drp-month-title">{blockStart} – {blockStart + 11}</span>
            <button
              type="button"
              className="snt-drp-month-nav"
              onClick={() => setViewDate(new Date(blockStart + 12, 0, 1))}
              aria-label={t('dateRange.nextYears')}
            >
              <ChevronRight />
            </button>
          </div>
          <div className="snt-drp-months">
            {Array.from({ length: 12 }, (_, i) => {
              const yearStart = new Date(blockStart + i, 0, 1)
              const out =
                (minBound && endOfYear(yearStart) < minBound) || (maxBound && yearStart > maxBound)
              return (
                <button
                  key={i}
                  type="button"
                  className={`snt-drp-month-cell${vStart.getFullYear() === blockStart + i ? ' active' : ''}`}
                  onClick={() => pickPeriod('year', yearStart)}
                  disabled={out}
                >
                  {blockStart + i}
                </button>
              )
            })}
          </div>
        </>
      )
    }
    return renderMonth(viewDate, { onDayClick: (d) => pickPeriod(viewMode === 'week' ? 'week' : 'day', d) })
  }

  const renderRangePopover = () => (
    <>
      <div className="snt-drp-calendars">
        {renderMonth(viewDate, { next: false, onDayClick: onRangeDayClick, hoverable: !!draft.start && !draft.end })}
        {renderMonth(addMonths(viewDate, 1), { prev: false, onDayClick: onRangeDayClick, hoverable: !!draft.start && !draft.end })}
      </div>
      <div className="snt-drp-footer">
        {timed && (
          <div className="snt-drp-times">
            <label className="snt-drp-time">
              <span>{t('dateRange.from')}</span>
              <input
                type="time"
                value={draftTimes.start}
                onChange={(e) => setDraftTimes((tm) => ({ ...tm, start: e.target.value }))}
              />
            </label>
            <label className="snt-drp-time">
              <span>{t('dateRange.to')}</span>
              <input
                type="time"
                value={draftTimes.end}
                onChange={(e) => setDraftTimes((tm) => ({ ...tm, end: e.target.value }))}
              />
            </label>
          </div>
        )}
        <div className="snt-drp-actions">
          <SntButton onClick={() => setOpen(null)}>{t('dateRange.cancel')}</SntButton>
          <SntButton variant="emphasis" onClick={onApply} disabled={!draft.start || !draft.end}>
            {t('dateRange.apply')}
          </SntButton>
        </div>
      </div>
    </>
  )

  const showModes = choices.length > 0 && !disabled
  const label = displayText(value, intlLocale, enableTime)

  const modesGroup = showModes && (
    <div className="snt-drp-modes" role="group" aria-label={t('dateRange.mode.group')} ref={modesRef}>
      {choices.map((k) => {
        if (k === 'custom') {
          return (
            <button
              key={k}
              ref={moreRef}
              type="button"
              className={`snt-drp-mode snt-drp-more${activeKey === 'custom' || menuOpen ? ' active' : ''}`}
              onClick={() => onChoiceClick(k)}
              title={t('dateRange.mode.custom')}
              aria-label={t('dateRange.mode.custom')}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
            >
              ...
            </button>
          )
        }
        return (
          <button
            key={k}
            type="button"
            className={`snt-drp-mode${activeKey === k ? ' active' : ''}`}
            onClick={() => onChoiceClick(k)}
            aria-pressed={activeKey === k}
          >
            {choiceLabel(t, k, customPresets)}
          </button>
        )
      })}
    </div>
  )

  const nav = !hideNav && (navigable ? (
    <div className={`snt-drp-nav${open ? ' open' : ''}`}>
      <button
        type="button"
        className="snt-drp-arrow"
        onClick={() => onStep(-1)}
        disabled={prevDisabled}
        aria-label={t('dateRange.prev')}
      >
        <ChevronLeft />
      </button>
      <button
        type="button"
        ref={displayRef}
        className={`snt-drp-display${timed ? ' snt-drp-display-time' : ''}`}
        onClick={onDisplayClick}
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={!!open}
      >
        {label}
      </button>
      <button
        type="button"
        className="snt-drp-arrow"
        onClick={() => onStep(+1)}
        disabled={nextDisabled}
        aria-label={t('dateRange.next')}
      >
        <ChevronRight />
      </button>
      {/* in the group, so it reads as part of the ‹ date › navigation */}
      <button
        type="button"
        className="snt-drp-arrow snt-drp-reset"
        onClick={onToday}
        disabled={disabled || containsNow}
        title={t('dateRange.today')}
        aria-label={t('dateRange.today')}
      >
        <ResetIcon />
      </button>
    </div>
  ) : (
    <div className="snt-drp-label">{label}</div>
  ))

  return (
    <div
      className={`snt-drp${direction === 'vertical' ? ' snt-drp-vertical' : ''}${disabled ? ' snt-drp-disabled' : ''}`}
      ref={rootRef}
    >
      {direction === 'vertical' ? <>{nav}{modesGroup}</> : <>{modesGroup}{nav}</>}

      {menuOpen && !disabled && createPortal(
        <div
          className="snt-drp-menu"
          role="menu"
          ref={menuRef}
          style={{ top: menuPos.top, left: menuPos.left }}
        >
          {menuPresets.map((k) => (
            <button
              key={k}
              type="button"
              role="menuitem"
              className="snt-drp-menu-item"
              onClick={() => pickPreset(k)}
            >
              {choiceLabel(t, k, customPresets)}
            </button>
          ))}
          {menuPresets.length > 0 && <div className="snt-drp-menu-divider" role="separator" />}
          <button type="button" role="menuitem" className="snt-drp-menu-item" onClick={onCustomRange}>
            {t('dateRange.customRange')}
          </button>
        </div>,
        document.body,
      )}

      {open && !disabled && createPortal(
        <div
          className={`snt-drp-popover${open === 'range' ? ' snt-drp-popover-range' : ''}`}
          role="dialog"
          ref={popoverRef}
          style={{ top: popoverPos.top, left: popoverPos.left }}
        >
          <div className="snt-drp-popover-tail" style={{ left: popoverPos.tail }} />
          {open === 'range' ? renderRangePopover() : (
            <>
              {renderSinglePopover()}
              <button type="button" className="snt-drp-today" onClick={onCalendarToday}>
                {t('dateRange.today')}
              </button>
            </>
          )}
        </div>,
        document.body,
      )}
    </div>
  )
}

/**
 * Build a default value for the picker. Returns { viewMode, start, end } as JS Dates.
 *
 * Accepts a built-in view mode ('day'|'week'|'month'|'year'|'hour'|'custom') or a
 * preset key from DATE_RANGE_PRESETS (e.g. 'last_7d', 'rolling_12_months'). Preset
 * keys resolve to a { viewMode: 'custom', start, end } range so the picker shows the
 * range and lights the matching preset button.
 */
export function getDefaultDateRange(viewModeOrPreset = 'week', weekStart = 'MONDAY') {
  if (isPresetKey(viewModeOrPreset)) {
    const r = getPresetRange(viewModeOrPreset, new Date(), weekStart)
    if (r) return { viewMode: 'custom', start: r.start, end: r.end }
  }
  const now = new Date()
  const mode = isBuiltInMode(viewModeOrPreset) ? viewModeOrPreset : 'week'
  const range = snapToMode(mode, { start: now, end: now }, weekStartIndex(weekStart))
  return { viewMode: mode, ...range }
}
