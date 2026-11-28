import { LendersView } from "@/app/(app)/accounts/loans/lenders/lenders-view"
import {
  defaultLenderSort,
  sortableLenderColumns,
  type LenderColumnId,
} from "@/lib/loans"
import { getLendersPage } from "@/lib/loans-data"
import { parsePageParams, parseSortParams } from "@/lib/page-query"
import { requireModule } from "@/lib/permissions"

export const metadata = { title: "Lenders" }

export default async function LendersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  await requireModule("loans")
  const params = await searchParams
  const { q } = parsePageParams(params)
  const sort = parseSortParams<LenderColumnId>(
    params,
    sortableLenderColumns,
    defaultLenderSort,
  )
  const data = await getLendersPage({ q, sort })

  return (
    <LendersView
      lenders={data.lenders}
      totals={data.totals}
      error={data.error}
      initialQuery={q}
      sort={sort}
    />
  )
}
