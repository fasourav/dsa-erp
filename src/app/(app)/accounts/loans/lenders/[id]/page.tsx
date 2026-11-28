import { LenderDetailView } from "@/app/(app)/accounts/loans/lenders/[id]/lender-detail-view"
import { getLenderDetail } from "@/lib/loans-data"
import { requireModule } from "@/lib/permissions"

export const metadata = { title: "Lender Statement" }

export default async function LenderDetailPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  await requireModule("loans")
  const { id } = await params
  const detail = await getLenderDetail(id)

  return (
    <LenderDetailView
      lender={detail.lender}
      loans={detail.loans}
      statement={detail.statement}
      lenders={detail.lenderOptions}
      bankAccounts={detail.bankAccounts}
      paymentMethods={detail.paymentMethods}
      error={detail.error}
    />
  )
}
