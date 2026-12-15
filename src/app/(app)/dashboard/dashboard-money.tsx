"use client"

import { useSeesMoney } from "@/components/access-provider"
import { Money } from "@/components/money"
import { formatCompactParts, formatExactBdt } from "@/lib/dashboard-metrics"
import { cn } from "@/lib/utils"

const COMPACT_MIN = 100_000
const CRORE = 10_000_000

export function isCompactDashboardMoney(value: number): boolean {
  return Number.isFinite(value) && Math.abs(value) >= COMPACT_MIN
}

export function formatDashboardExact(value: number): string {
  return formatExactBdt(value).replace(/\.00$/, "")
}

export function formatDashboardCompactParts(value: number): {
  sign: string
  amount: string
  unit: "L" | "Cr"
} | null {
  if (!isCompactDashboardMoney(value)) return null
  const sign = value < 0 ? "-" : ""
  const abs = Math.abs(value)
  let parts = formatCompactParts(abs)
  // Promote values whose 2-decimal Lakh rounding reaches 100.00 (e.g. 99,99,950..99,99,999) to Cr.
  if (parts.unit === "L" && Number(parts.text.slice(1)) >= 100) {
    parts = formatCompactParts(Math.max(abs, CRORE))
  }
  const amount = parts.text.startsWith("৳") ? parts.text.slice(1) : parts.text
  return {
    sign,
    amount,
    unit: parts.unit as "L" | "Cr",
  }
}

export function DashboardMoney({
  value,
  size = "default",
  className,
}: {
  value: number
  size?: "default" | "kpi"
  className?: string
}) {
  const seesMoney = useSeesMoney()
  if (!seesMoney) {
    return <span className={cn("text-muted-foreground", className)}>Hidden</span>
  }

  const parts = formatDashboardCompactParts(value)
  if (!parts) {
    return <Money value={value} size={size} className={className} />
  }

  const exact = formatExactBdt(value)
  const spoken = formatDashboardExact(value)

  return (
    <span title={exact} className={cn("whitespace-nowrap tabular-nums", className)}>
      <span className="inline">
        <span aria-hidden="true">
          {parts.sign}
          <span className="mr-[0.07em] font-medium opacity-90">৳</span>
          {parts.amount}{" "}
          <span
            className={cn(
              size === "kpi"
                ? "text-[0.68em] font-semibold opacity-65"
                : "text-[0.76em] font-semibold opacity-65",
            )}
          >
            {parts.unit}
          </span>
        </span>
        <span className="sr-only">{spoken}</span>
      </span>
    </span>
  )
}
