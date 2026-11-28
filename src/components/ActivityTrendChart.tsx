import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'

export type ActivityTrendPoint = {
  date: string
  activeDevices: number
  sessions: number
}

export function ActivityTrendChart({
  points,
  onSelectDate,
}: {
  points: ActivityTrendPoint[]
  onSelectDate: (index: number) => void
}) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart
        data={points}
        margin={{ top: 12, right: 18, bottom: 4, left: 0 }}
        onClick={(state) => {
          const index = Number(state?.activeTooltipIndex)
          if (Number.isInteger(index) && index >= 0 && index < points.length) onSelectDate(index)
        }}
      >
        <CartesianGrid stroke="var(--border)" strokeDasharray="3 4" vertical={false} />
        <XAxis dataKey="date" tickLine={false} axisLine={false} tick={{ fill: 'var(--muted)', fontSize: 12 }} />
        <YAxis allowDecimals={false} tickLine={false} axisLine={false} tick={{ fill: 'var(--muted)', fontSize: 12 }} width={32} />
        <Tooltip
          contentStyle={{ border: '1px solid var(--border)', borderRadius: 10, background: 'var(--surface)' }}
          labelStyle={{ color: 'var(--text)', fontWeight: 700 }}
        />
        <Legend verticalAlign="top" height={32} />
        <Line
          type="monotone"
          dataKey="activeDevices"
          name="Active devices"
          stroke="var(--primary)"
          strokeWidth={2.5}
          dot={(props) => (
            <circle
              className="activity-trend-dot"
              cx={props.cx}
              cy={props.cy}
              r={4}
              fill="var(--primary)"
              stroke="var(--surface)"
              strokeWidth={2}
              role="button"
              tabIndex={0}
              aria-label={`View active devices for ${points[props.index]?.date ?? 'this date'}`}
              onClick={(event) => { event.stopPropagation(); onSelectDate(props.index) }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  onSelectDate(props.index)
                }
              }}
            />
          )}
          activeDot={{ r: 5 }}
        />
        <Line
          type="monotone"
          dataKey="sessions"
          name="PWA sessions"
          stroke="var(--good)"
          strokeWidth={2.5}
          dot={(props) => (
            <circle
              className="activity-trend-dot"
              cx={props.cx}
              cy={props.cy}
              r={4}
              fill="var(--good)"
              stroke="var(--surface)"
              strokeWidth={2}
              role="button"
              tabIndex={0}
              aria-label={`View PWA sessions for ${points[props.index]?.date ?? 'this date'}`}
              onClick={(event) => { event.stopPropagation(); onSelectDate(props.index) }}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  onSelectDate(props.index)
                }
              }}
            />
          )}
          activeDot={{ r: 5 }}
        />
      </LineChart>
    </ResponsiveContainer>
  )
}
