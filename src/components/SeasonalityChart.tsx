import { Bar, CartesianGrid, Legend, Line, ComposedChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { MonthBreakdownA } from '../lib/scenarios'

const MONTH_LABELS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic']

export default function SeasonalityChart({ months }: { months: MonthBreakdownA[] }) {
  const data = months.map((m) => ({
    month: MONTH_LABELS[m.month - 1],
    occupiedNights: Math.round(m.occupiedNights * 10) / 10,
    personalUseDays: m.personalUseDays,
    adr: Math.round(m.adr),
  }))

  return (
    <ResponsiveContainer width="100%" height={260}>
      <ComposedChart data={data}>
        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
        <XAxis dataKey="month" fontSize={12} />
        <YAxis yAxisId="left" fontSize={12} label={{ value: 'noches', angle: -90, position: 'insideLeft', fontSize: 11 }} />
        <YAxis yAxisId="right" orientation="right" fontSize={12} label={{ value: 'ADR $', angle: 90, position: 'insideRight', fontSize: 11 }} />
        <Tooltip />
        <Legend />
        <Bar yAxisId="left" dataKey="occupiedNights" name="Noches ocupadas" fill="#0ea5e9" radius={[3, 3, 0, 0]} />
        <Bar yAxisId="left" dataKey="personalUseDays" name="Uso personal" fill="#f59e0b" radius={[3, 3, 0, 0]} />
        <Line yAxisId="right" type="monotone" dataKey="adr" name="ADR" stroke="#16a34a" strokeWidth={2} dot={false} />
      </ComposedChart>
    </ResponsiveContainer>
  )
}
