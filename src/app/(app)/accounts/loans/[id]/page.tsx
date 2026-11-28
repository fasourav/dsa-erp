import { LoanDetailView } from "@/app/(app)/accounts/loans/[id]/loan-detail-view"
import { getLoanDetail } from "@/lib/loans-data"
import { requireModule } from "@/lib/permissions"

export const metadata = { title: "Loan Details" }

export default async function LoanDetailPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  await requireModule("loans")
  const { id } = await params
  const detail = await getLoanDetail(id)

  return (
    <LoanDetailView
      loan={detail.loan}
      entries={detail.entries}
      lenders={detail.lenderOptions}
      activeLoans={detail.activeLoans}
      bankAccounts={detail.bankAccounts}
      paymentMethods={detail.paymentMethods}
      error={detail.error}
    />
  )
}
