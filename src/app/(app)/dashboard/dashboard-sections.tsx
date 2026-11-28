import { DashboardView } from "@/app/(app)/dashboard/dashboard-view"
import { getDashboard } from "@/lib/dashboard-data"
import { getDashboardLoansSummary } from "@/lib/loans-data"
import { getProjectsOverBudget } from "@/lib/project-budget"

export async function DashboardMain({
  scopeYear,
  showAssets,
  showLoans = false,
}: {
  scopeYear: number | null
  showAssets: boolean
  showLoans?: boolean
}) {
  const [{ model, error }, overBudget, loansSummary] = await Promise.all([
    getDashboard(scopeYear, new Date(), showAssets),
    getProjectsOverBudget(),
    showLoans ? getDashboardLoansSummary() : Promise.resolve(null),
  ])

  return (
    <DashboardView
      model={model}
      error={error}
      overBudget={overBudget}
      showAssets={showAssets}
      loansSummary={loansSummary}
    />
  )
}
