import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '../lib/api'

interface AlertDto {
  id: string
  source: string
  source_id: string | null
  summary: string
  service: string
  metric: string | null
  error_signature: string | null
  severity_hint: string | null
  dedup_key: string | null
  alert_group_id: string | null
  reported_at: string
  created_at: string
}

interface AlertListResponse {
  alerts: AlertDto[]
  total: number
}

interface AlertGroupDto {
  id: string
  dedup_key: string
  service: string
  first_seen: string
  last_seen: string
  occurrence_count: number
  linked_incident_id: string | null
  alerts: AlertDto[]
}

const SOURCES = ['ELF', 'Monitoring', 'API', 'Slack', 'Manual']

const SEV_COLOR: Record<string, string> = {
  P1: 'var(--color-error)',
  P2: 'var(--color-warning)',
  P3: 'var(--color-primary)',
  P4: 'var(--color-muted)',
}

function SeverityBadge({ hint }: { hint: string | null }) {
  const label = hint?.toUpperCase() ?? '—'
  const color = SEV_COLOR[label] ?? 'var(--color-muted)'
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 5,
      fontSize: 12, fontWeight: 600, color,
    }}>
      <span style={{ width: 7, height: 7, borderRadius: '50%', background: color, flexShrink: 0 }} />
      {label}
    </span>
  )
}

function timeAgo(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime()
  const s = Math.floor(diff / 1000)
  if (s < 60) return `${s}s ago`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m ago`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h ago`
  return new Date(iso).toLocaleDateString()
}

function AlertGroupDetail({ groupId }: { groupId: string }) {
  const { data, isLoading } = useQuery<AlertGroupDto>({
    queryKey: ['alert-group', groupId],
    queryFn: () => api.get<AlertGroupDto>(`/alert-groups/${groupId}`),
  })

  if (isLoading) return <div style={{ padding: '12px 0', color: 'var(--color-muted)', fontSize: 13 }}>Loading group…</div>
  if (!data) return null

  return (
    <div style={{
      margin: '12px 0 4px',
      padding: '14px 16px',
      background: 'var(--color-surface-soft)',
      borderRadius: 'var(--radius-sm)',
      border: '1px solid var(--color-hairline)',
    }}>
      <div style={{ display: 'flex', gap: 24, flexWrap: 'wrap', marginBottom: 12 }}>
        <Stat label="Occurrences" value={String(data.occurrence_count)} />
        <Stat label="First seen" value={timeAgo(data.first_seen)} />
        <Stat label="Last seen" value={timeAgo(data.last_seen)} />
        <Stat label="Dedup key" value={data.dedup_key} mono />
        {data.linked_incident_id && (
          <Stat label="Incident" value={data.linked_incident_id.slice(0, 8) + '…'} />
        )}
      </div>
      {data.alerts.length > 1 && (
        <div>
          <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--color-muted)', marginBottom: 6, textTransform: 'uppercase', letterSpacing: '0.05em' }}>
            All {data.alerts.length} alerts in group
          </div>
          {data.alerts.slice(0, 5).map(a => (
            <div key={a.id} style={{
              display: 'flex', gap: 10, alignItems: 'center',
              padding: '5px 0', borderBottom: '1px solid var(--color-hairline)', fontSize: 13,
            }}>
              <SeverityBadge hint={a.severity_hint} />
              <span style={{ flex: 1, color: 'var(--color-body)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.summary}</span>
              <span style={{ color: 'var(--color-muted)', flexShrink: 0 }}>{timeAgo(a.created_at)}</span>
            </div>
          ))}
          {data.alerts.length > 5 && (
            <div style={{ fontSize: 12, color: 'var(--color-muted)', paddingTop: 6 }}>
              +{data.alerts.length - 5} more
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function Stat({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div>
      <div style={{ fontSize: 11, color: 'var(--color-muted)', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: 2 }}>{label}</div>
      <div style={{ fontSize: 13, color: 'var(--color-body)', fontFamily: mono ? 'var(--font-mono)' : undefined }}>{value}</div>
    </div>
  )
}

function AlertRow({ alert }: { alert: AlertDto }) {
  const [open, setOpen] = useState(false)

  return (
    <>
      <tr
        onClick={() => alert.alert_group_id && setOpen(o => !o)}
        style={{
          cursor: alert.alert_group_id ? 'pointer' : 'default',
          background: open ? 'var(--color-surface-blue)' : undefined,
        }}
        onMouseEnter={e => { if (!open) (e.currentTarget as HTMLTableRowElement).style.background = 'var(--color-surface-soft)' }}
        onMouseLeave={e => { if (!open) (e.currentTarget as HTMLTableRowElement).style.background = '' }}
      >
        <td style={td}><SeverityBadge hint={alert.severity_hint} /></td>
        <td style={td}>
          <span style={{
            display: 'inline-block', padding: '2px 8px', borderRadius: 4,
            background: 'var(--blue-100)', color: 'var(--blue-700)',
            fontSize: 12, fontWeight: 500,
          }}>
            {alert.service}
          </span>
        </td>
        <td style={td}>
          <span style={{ fontSize: 12, color: 'var(--color-muted)' }}>{alert.source}</span>
        </td>
        <td style={{ ...td, maxWidth: 400 }}>
          <span style={{ color: 'var(--color-body)', fontSize: 14 }}>{alert.summary}</span>
          {alert.metric && (
            <span style={{ marginLeft: 8, fontSize: 12, fontFamily: 'var(--font-mono)', color: 'var(--color-muted)' }}>
              {alert.metric}
            </span>
          )}
        </td>
        <td style={{ ...td, color: 'var(--color-muted)', fontSize: 13, whiteSpace: 'nowrap' }}>
          {timeAgo(alert.created_at)}
        </td>
        <td style={{ ...td, textAlign: 'center', fontSize: 12, color: 'var(--color-muted)' }}>
          {alert.alert_group_id ? (open ? '▲' : '▼') : null}
        </td>
      </tr>
      {open && alert.alert_group_id && (
        <tr>
          <td colSpan={6} style={{ padding: '0 16px 12px', background: 'var(--color-surface-blue)' }}>
            <AlertGroupDetail groupId={alert.alert_group_id} />
          </td>
        </tr>
      )}
    </>
  )
}

const td: React.CSSProperties = {
  padding: '12px 16px',
  verticalAlign: 'middle',
  borderBottom: '1px solid var(--color-hairline)',
}

export default function Alerts() {
  const [source, setSource]   = useState('')
  const [service, setService] = useState('')

  const params = new URLSearchParams()
  if (source)  params.set('source',  source)
  if (service) params.set('service', service)
  params.set('limit', '100')

  const { data, isLoading, isError } = useQuery<AlertListResponse>({
    queryKey: ['alerts', source, service],
    queryFn: () => api.get<AlertListResponse>(`/alerts?${params.toString()}`),
  })

  return (
    <div>
      {/* Page header */}
      <div style={{
        background: 'var(--white)',
        borderBottom: '1px solid var(--color-hairline)',
        padding: '20px 28px',
        display: 'flex',
        alignItems: 'center',
        gap: 12,
      }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 20, fontWeight: 500, color: 'var(--color-ink-strong)' }}>Alerts</h1>
          <p style={{ margin: 0, marginTop: 2, fontSize: 13, color: 'var(--color-muted)' }}>
            Incoming alerts normalized and correlated into groups
          </p>
        </div>
        {data && (
          <span style={{
            marginLeft: 'auto',
            padding: '3px 10px',
            background: 'var(--blue-100)',
            color: 'var(--blue-700)',
            borderRadius: 12,
            fontSize: 13,
            fontWeight: 500,
          }}>
            {data.total} total
          </span>
        )}
      </div>

      {/* Filters */}
      <div style={{
        background: 'var(--white)',
        borderBottom: '1px solid var(--color-hairline)',
        padding: '12px 28px',
        display: 'flex',
        gap: 12,
        alignItems: 'center',
      }}>
        <select
          value={source}
          onChange={e => setSource(e.target.value)}
          style={filterInput}
        >
          <option value="">All sources</option>
          {SOURCES.map(s => <option key={s} value={s}>{s}</option>)}
        </select>

        <input
          type="text"
          placeholder="Filter by service…"
          value={service}
          onChange={e => setService(e.target.value)}
          style={{ ...filterInput, width: 200 }}
        />

        {(source || service) && (
          <button
            onClick={() => { setSource(''); setService('') }}
            style={{ fontSize: 13, color: 'var(--color-primary)', background: 'none', border: 'none', cursor: 'pointer', padding: 0 }}
          >
            Clear filters
          </button>
        )}
      </div>

      {/* Content */}
      <div style={{ padding: 28 }}>
        {isLoading && (
          <div style={{ textAlign: 'center', padding: 60, color: 'var(--color-muted)' }}>Loading alerts…</div>
        )}

        {isError && (
          <div style={{ textAlign: 'center', padding: 60, color: 'var(--color-error)' }}>
            Failed to load alerts
          </div>
        )}

        {!isLoading && data?.alerts.length === 0 && (
          <div style={{
            textAlign: 'center', padding: '60px 20px',
            background: 'var(--white)',
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--color-hairline)',
          }}>
            <div style={{ fontSize: 32, marginBottom: 12 }}>📭</div>
            <div style={{ fontSize: 16, fontWeight: 500, color: 'var(--color-ink-strong)', marginBottom: 8 }}>No alerts yet</div>
            <div style={{ fontSize: 13, color: 'var(--color-muted)', marginBottom: 20 }}>
              Send alerts to the ingestion endpoint to see them here.
            </div>
            <code style={{
              display: 'inline-block',
              background: 'var(--color-surface-soft)',
              border: '1px solid var(--color-hairline)',
              borderRadius: 6,
              padding: '10px 16px',
              fontSize: 12,
              fontFamily: 'var(--font-mono)',
              color: 'var(--color-body)',
              textAlign: 'left',
            }}>
              {`curl -s -X POST http://localhost:8080/api/alerts \\
  -H "Authorization: Bearer <token>" \\
  -H "Content-Type: application/json" \\
  -d '{"source":"ELF","summary":"DB latency spike","service":"checkout-service","severityHint":"P2"}'`}
            </code>
          </div>
        )}

        {!isLoading && data && data.alerts.length > 0 && (
          <div style={{
            background: 'var(--white)',
            borderRadius: 'var(--radius-md)',
            border: '1px solid var(--color-hairline)',
            overflow: 'hidden',
          }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ background: 'var(--color-surface-soft)' }}>
                  {['Severity', 'Service', 'Source', 'Summary', 'Time', ''].map(col => (
                    <th key={col} style={{
                      padding: '10px 16px',
                      fontSize: 11,
                      fontWeight: 600,
                      textTransform: 'uppercase',
                      letterSpacing: '0.06em',
                      color: 'var(--color-muted)',
                      textAlign: 'left',
                      borderBottom: '1px solid var(--color-hairline)',
                    }}>
                      {col}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {data.alerts.map(alert => <AlertRow key={alert.id} alert={alert} />)}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}

const filterInput: React.CSSProperties = {
  padding: '7px 10px',
  border: '1px solid var(--color-hairline)',
  borderRadius: 'var(--radius-sm)',
  fontSize: 13,
  color: 'var(--color-body)',
  background: 'var(--white)',
  outline: 'none',
}
