import { useState } from 'react'
import { CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { DotItemDotProps } from 'recharts'
import { delayMetrics, formatDelayInterval, formatDelayMinutes, formatDelayTime, chartTickBudget } from '../../utils/delaySeries'
import type { DelayBucket, DelayMetric } from '../../utils/delaySeries'

interface DelayChartProps {
  buckets: DelayBucket[]
  end: number
  bucket: number
  visible: readonly DelayMetric[]
}

export default function DelayChart({ buckets, end, bucket, visible }: DelayChartProps) {
  const first = buckets[0].time
  const singleTime = first === end
  const [tickBudget, setTickBudget] = useState(4)
  const stride = Math.max(1, Math.ceil(buckets.length / tickBudget))
  const ticks = buckets.filter((_, index) => index % stride === 0).map(({ time }) => time)

  function isolatedDot({ cx, cy, index, stroke, dataKey }: DotItemDotProps) {
    if (cx == null || cy == null || (dataKey !== 'average' && dataKey !== 'maximum')) return null
    if (buckets[index - 1]?.[dataKey] != null || buckets[index + 1]?.[dataKey] != null) return null
    return <circle cx={cx} cy={cy} r={3} fill={stroke} />
  }

  return (
    <div className="delay-chart min-w-0" aria-label="Evolució dels retards per interval">
      <ResponsiveContainer width="100%" height="100%" minWidth={0} onResize={(width) => setTickBudget(chartTickBudget(width, 8))}>
        <LineChart data={buckets} margin={{ left: 0, right: 16, top: 8, bottom: 0 }}>
          <CartesianGrid stroke="currentColor" strokeOpacity={0.12} vertical={false} />
          <XAxis
            type="number" scale="time" dataKey="time" ticks={ticks}
            domain={singleTime ? [first - bucket / 2, end + bucket / 2] : [first, end]}
            tickFormatter={formatDelayTime} minTickGap={20} tick={{ fill: 'var(--app-muted)', fontSize: 11 }}
            tickLine={false} axisLine={false}
          />
          <YAxis
            domain={[(min: number) => Math.min(min, 0), (max: number) => Math.max(max, 1)]}
            width={66} tickFormatter={formatDelayMinutes} tick={{ fill: 'var(--app-muted)', fontSize: 11 }}
            tickLine={false} axisLine={false}
          />
          <ReferenceLine y={0} stroke="var(--app-muted)" strokeDasharray="4 4" />
          <Tooltip
            filterNull={false} isAnimationActive={false}
            content={({ active, label }) => {
              const point = active ? buckets.find(({ time }) => time === Number(label)) : undefined
              if (!point) return null
              return (
                <div className="space-y-1 rounded-lg border border-app-border bg-app-bg px-3 py-2 text-xs [overflow-wrap:anywhere]">
                  <p>{formatDelayInterval(point.time, bucket, end)}</p>
                  {visible.map((metric) => (
                    <p key={metric} style={{ color: delayMetrics[metric].color }}>
                      {delayMetrics[metric].label} · {formatDelayMinutes(point[metric])}
                    </p>
                  ))}
                </div>
              )
            }}
          />
          <Legend wrapperStyle={{ fontSize: 12 }} />
          {visible.map((key) => (
            <Line
              key={key} type="linear" dataKey={key} name={delayMetrics[key].label} stroke={delayMetrics[key].color} strokeWidth={2} strokeDasharray={key === 'maximum' ? '6 3' : undefined}
              connectNulls={false} dot={isolatedDot} activeDot={{ r: 4 }} isAnimationActive={false}
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}
