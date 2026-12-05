import { useState } from 'react'
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { DotItemDotProps } from 'recharts'
import { formatDelayDate, formatDelayMinutes, formatDelayTime, chartTickBudget } from '../../utils/delaySeries'
import type { tripDelayPoints } from '../../utils/tripHistory'

export default function TripDelayChart({ points }: { points: ReturnType<typeof tripDelayPoints> }) {
  const first = points[0].time
  const last = points[points.length - 1].time
  const [tickBudget, setTickBudget] = useState(4)
  const stride = Math.max(1, Math.ceil(points.length / tickBudget))

  function isolatedDot({ cx, cy, index, stroke }: DotItemDotProps) {
    if (cx == null || cy == null || points[index - 1]?.minutes != null || points[index + 1]?.minutes != null) return null
    return <circle cx={cx} cy={cy} r={3} fill={stroke} />
  }

  return (
    <div className="trip-delay-chart min-w-0" aria-label="Retard del viatge en minuts per hora de Barcelona">
      <ResponsiveContainer width="100%" height="100%" minWidth={0} onResize={(width) => setTickBudget(chartTickBudget(width, 6))}>
        <LineChart data={points} margin={{ left: 0, right: 12, top: 8, bottom: 0 }}>
          <CartesianGrid stroke="currentColor" strokeOpacity={0.12} vertical={false} />
          <XAxis type="number" scale="time" dataKey="time"
            ticks={points.filter((_, index) => index % stride === 0).map(({ time }) => time)}
            domain={first === last ? [first - 30_000, last + 30_000] : [first, last]}
            tickFormatter={formatDelayTime} minTickGap={16} tick={{ fill: 'var(--app-muted)', fontSize: 10 }} />
          <YAxis width={52} domain={[(min: number) => Math.min(min, 0), (max: number) => Math.max(max, 1)]}
            tickFormatter={formatDelayMinutes} tick={{ fill: 'var(--app-muted)', fontSize: 10 }} />
          <ReferenceLine y={0} stroke="var(--app-muted)" strokeDasharray="4 4" />
          <Tooltip filterNull={false} isAnimationActive={false} content={({ active, label }) => {
            const point = active ? points.find(({ time }) => time === Number(label)) : undefined
            return point && (
              <div className="rounded-lg border border-app-border bg-app-bg px-2 py-1 text-xs [overflow-wrap:anywhere]">
                <p>{formatDelayDate(point.time)}</p>
                <p>{formatDelayMinutes(point.minutes)}</p>
              </div>
            )
          }} />
          <Line type="linear" dataKey="minutes" stroke="var(--app-accent)" strokeWidth={2}
            connectNulls={false} dot={isolatedDot} activeDot={{ r: 4 }} isAnimationActive={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}
