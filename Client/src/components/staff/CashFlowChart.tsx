'use client'

import { Bar, CartesianGrid, ComposedChart, Legend, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { kes } from '@/lib/format'
import type { CashFlowPoint } from '@/lib/types'

function compactKes(value: number) {
  const abs = Math.abs(value)
  const sign = value < 0 ? '-' : ''
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(abs % 1_000_000 === 0 ? 0 : 1)}M`
  if (abs >= 1_000) return `${sign}${Math.round(abs / 1_000)}k`
  return `${value}`
}

export default function CashFlowChart({ series }: { series: CashFlowPoint[] }) {
  if (series.length === 0) {
    return (
      <div className="flex h-[280px] w-full items-center justify-center text-muted">
        No cash flow data in this range.
      </div>
    )
  }

  return (
    <div className="h-[280px] w-full">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={series} margin={{ top: 8, right: 12, bottom: 4, left: 4 }}>
          <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--color-line)" />
          <XAxis
            dataKey="label"
            tick={{ fill: 'var(--color-muted)', fontSize: 12 }}
            tickLine={false}
            axisLine={{ stroke: 'var(--color-line)' }}
            minTickGap={16}
          />
          <YAxis
            tickFormatter={compactKes}
            tick={{ fill: 'var(--color-muted)', fontSize: 12 }}
            tickLine={false}
            axisLine={false}
            width={56}
          />
          <Tooltip
            formatter={(value, name) => [kes(Number(value ?? 0)), String(name ?? '')]}
            contentStyle={{
              backgroundColor: 'var(--color-white)',
              borderColor: 'var(--color-line)',
              borderRadius: 'var(--radius-control)',
              color: 'var(--color-ink)',
            }}
            labelStyle={{ color: 'var(--color-ink)', fontWeight: 600 }}
          />
          <Legend wrapperStyle={{ fontSize: 13 }} />
          <Bar dataKey="grossCollectionsKes" name="Gross collections" fill="var(--color-emerald)" radius={[2, 2, 0, 0]} maxBarSize={32} />
          <Bar dataKey="refundsKes" name="Refunds" fill="var(--color-red)" radius={[2, 2, 0, 0]} maxBarSize={32} />
          <Line type="monotone" dataKey="netCollectionsKes" name="Net cash" stroke="var(--color-ink)" strokeWidth={2.5} dot={{ r: 3 }} activeDot={{ r: 5 }} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  )
}
