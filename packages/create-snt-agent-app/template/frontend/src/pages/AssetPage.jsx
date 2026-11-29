import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { SntCard, SntLoadingOverlay, SntMessage } from '@sensolus/snt-agent-kit'
import { useLocale, formatDateTime } from '../i18n'

const FIELDS = 'serial,name,status,productName,lastSeenAlive,lastLocationUpdate,lastAddress'

/**
 * One asset, opened as a tab on the platform's asset detail page (sensolus-app.yaml,
 * assetTabs: path /asset/{serial}). The platform frames it below its own tab bar, so
 * it shows no header or tabs of its own.
 *
 * The serial in the URL is a hint, never a permission: the device is read through the
 * Sensolus API with the user's token, which returns it only when that user may see it.
 */
export function AssetPage() {
  const { serial } = useParams()
  const { t, intlLocale, timezone } = useLocale()
  const [device, setDevice] = useState(null)
  const [state, setState] = useState('loading') // loading | found | notFound | error
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    setState('loading')
    fetch(`/api/devices/byFilter?fields=${encodeURIComponent(FIELDS)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        maxResults: 100,
        startIndex: 0,
        // IDENTIFIER matches serials and names partially: keep only the exact serial.
        filter: { field: 'IDENTIFIER', value: serial, type: 'STRING', includedNull: false, includedNotNull: false },
      }),
    })
      .then(async (r) => {
        const data = await r.json()
        if (!r.ok) throw new Error(data.error || data.message || 'fetchFailed')
        return (data.data || []).find((d) => d.serial === serial) || null
      })
      .then((found) => {
        if (cancelled) return
        setDevice(found)
        setState(found ? 'found' : 'notFound')
      })
      .catch((err) => {
        if (cancelled) return
        setError(err.message)
        setState('error')
      })
    return () => {
      cancelled = true
    }
  }, [serial])

  if (state === 'loading') return <SntLoadingOverlay message={t('asset.loading')} />
  if (state === 'error') return <div className="page-container"><div className="error">{error === 'fetchFailed' ? t('asset.fetchFailed') : error}</div></div>
  if (state === 'notFound') {
    return (
      <div className="page-container">
        <SntMessage variant="info">{t('asset.notFound')}</SntMessage>
      </div>
    )
  }

  const rows = [
    ['devices.serial', device.serial],
    ['devices.product', device.productName],
    ['devices.status', device.status],
    ['devices.lastSeen', formatDateTime(device.lastSeenAlive, intlLocale, timezone)],
    ['devices.lastPosition', formatDateTime(device.lastLocationUpdate, intlLocale, timezone)],
    ['devices.lastAddress', device.lastAddress],
  ]

  return (
    <div className="page-container">
      <SntCard title={device.name || device.serial}>
        <div className="item-details">
          {rows.map(([key, value]) => (
            <div className="item-stat" key={key}>
              <span className="stat-label">{t(key)}</span>
              <span className="stat-value">{value || '-'}</span>
            </div>
          ))}
        </div>
      </SntCard>
    </div>
  )
}
