"use client"

import { MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react"
import Link from "next/link"
import { useState, useTransition, type ReactNode } from "react"

import { exportLoansGrid } from "@/app/(app)/accounts/export-actions"
import {
  closeLoan,
  deleteLoan,
  type LoanRepaymentResult,
} from "@/app/(app)/accounts/loans/actions"
import { LoanFormDialog } from "@/app/(app)/accounts/loans/loan-form-dialog"
import { LoanRepaymentDialog } from "@/app/(app)/accounts/loans/loan-repayment-dialog"
import { useCan, useSeesMoney } from "@/components/access-provider"
import { DataList } from "@/components/data-list"
import { DeleteConfirmDialog } from "@/components/delete-confirm-dialog"
import { ListExport } from "@/components/list-export"
import { ListSearch } from "@/components/list-search"
import { Money } from "@/components/money"
import { PageHeader } from "@/components/page-header"
import { StatusBadge } from "@/components/status-badge"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import type { BankAccountChoice } from "@/lib/bank-account"
import { formatIsoDate, formatMoney } from "@/lib/format"
import {
  rangeLabel,
  toggleSort,
  type SortState,
} from "@/lib/list-paging"
import {
  defaultLoanSort,
  loanColumns,
  loanTypeLabel,
  type ActiveLoanOption,
  type LenderOption,
  type LoanColumnId,
  type LoanRow,
  type LoansListKpis,
} from "@/lib/loans"
import { loanColumnStore } from "@/lib/loans-column-store"
import {
  LIST_PAGE_SIZE,
  pageSizeQueryValue,
  SERVER_PAGE_SIZES,
  sortQueryParams,
} from "@/lib/page-query"
import { savedToast } from "@/lib/saved"
import { useColumnVisibility } from "@/lib/use-column-visibility"
import { useUrlSearch } from "@/lib/use-url-search"

export function LoansView({
  loans,
  lenders,
  activeLoans,
  kpis,
  bankAccounts,
  paymentMethods,
  total,
  page,
  pageSize = LIST_PAGE_SIZE,
  error,
  initialQuery = "",
  sort = defaultLoanSort,
  pager,
}: {
  loans: LoanRow[]
  lenders: LenderOption[]
  activeLoans: ActiveLoanOption[]
  kpis: LoansListKpis
  bankAccounts: BankAccountChoice[]
  paymentMethods: string[]
  total: number
  page: number
  pageSize?: number
  error: string | null
  initialQuery?: string
  sort?: SortState<LoanColumnId>
  pager?: ReactNode
}) {
  const seesMoney = useSeesMoney()
  const canAdd = useCan("loans", "add")
  const canEdit = useCan("loans", "edit")
  const canDelete = useCan("loans", "delete")

  const visibility = useColumnVisibility(loanColumnStore)
  const { query, setQuery, setParams } = useUrlSearch(initialQuery, undefined, {
    options: SERVER_PAGE_SIZES,
    fallback: LIST_PAGE_SIZE,
  })

  const [loanDialogOpen, setLoanDialogOpen] = useState(false)
  const [editingLoan, setEditingLoan] = useState<LoanRow | null>(null)
  const [loanDialogSession, setLoanDialogSession] = useState(0)

  const [repaymentOpen, setRepaymentOpen] = useState(false)
  const [repaymentLoanId, setRepaymentLoanId] = useState<string | null>(null)
  const [repaymentSession, setRepaymentSession] = useState(0)

  const [settledPrompt, setSettledPrompt] = useState<
    NonNullable<LoanRepaymentResult["settledLoan"]> | null
  >(null)
  const [closingLoan, startCloseLoan] = useTransition()
  const [closeError, setCloseError] = useState<string | null>(null)

  const [deleteOpen, setDeleteOpen] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<LoanRow | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [deleting, startDelete] = useTransition()

  const effectiveTotal = error ? 0 : total
  const rangeStart =
    effectiveTotal === 0 || loans.length === 0
      ? 0
      : (page - 1) * pageSize + 1
  const rangeEnd =
    effectiveTotal === 0 || loans.length === 0
      ? 0
      : Math.min(effectiveTotal, rangeStart + loans.length - 1)

  function openLoanForm(loan: LoanRow | null) {
    setEditingLoan(loan)
    setLoanDialogSession((s) => s + 1)
    setLoanDialogOpen(true)
  }

  function openRepayment(loanId?: string) {
    setRepaymentLoanId(loanId ?? activeLoans[0]?.id ?? null)
    setRepaymentSession((s) => s + 1)
    setRepaymentOpen(true)
  }

  function handleCloseSettled() {
    if (!settledPrompt) return
    setCloseError(null)
    startCloseLoan(async () => {
      const result = await closeLoan(settledPrompt.id, settledPrompt.version)
      if (result.error) {
        setCloseError(result.error)
        return
      }
      savedToast()
      setSettledPrompt(null)
    })
  }

  function confirmDelete() {
    if (!pendingDelete) return
    const id = pendingDelete.id
    startDelete(async () => {
      try {
        const result = await deleteLoan(id)
        if (result.error) {
          setDeleteError(result.error)
          return
        }
        setDeleteOpen(false)
        setDeleteError(null)
      } catch {
        setDeleteError("Could not delete this loan.")
      }
    })
  }

  return (
    <div className="flex flex-col gap-3.5">
      <PageHeader
        title="Loans"
        description="Borrowed Loans & Repayments"
        className="mb-0 md:mb-2"
        actions={
          <>
            <ListExport
              loadGrid={() =>
                exportLoansGrid({
                  q: query,
                  sortKey: sort.key,
                  sortDir: sort.direction,
                })
              }
            />
            <Button
              variant="outline"
              className="pointer-coarse:h-11"
              nativeButton={false}
              render={<Link href="/accounts/loans/lenders" prefetch={false} />}
            >
              Lenders
            </Button>
            {canAdd ? (
              <Button
                type="button"
                variant="outline"
                className="pointer-coarse:h-11"
                disabled={activeLoans.length === 0}
                title={
                  activeLoans.length === 0
                    ? "Add an active loan before recording a repayment."
                    : undefined
                }
                onClick={() => openRepayment()}
              >
                Record Repayment
              </Button>
            ) : null}
            {canAdd ? (
              <Button
                type="button"
                className="pointer-coarse:h-11"
                onClick={() => openLoanForm(null)}
              >
                <Plus aria-hidden="true" data-icon="inline-start" />
                Add Loan
              </Button>
            ) : null}
          </>
        }
      />

      {settledPrompt && canEdit ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-fill px-4 py-3"
        >
          <div className="min-w-0">
            <p className="text-ui font-semibold">
              {settledPrompt.lenderName} has ৳0 outstanding principal.
            </p>
            <p className="text-caption text-muted-foreground">
              Mark this loan closed now, or keep it active if more tranches are expected.
            </p>
            {closeError ? (
              <p className="mt-1 text-caption text-destructive">{closeError}</p>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="pointer-coarse:h-11"
              disabled={closingLoan}
              onClick={() => setSettledPrompt(null)}
            >
              Keep Active
            </Button>
            <Button
              type="button"
              size="sm"
              className="pointer-coarse:h-11"
              disabled={closingLoan}
              onClick={handleCloseSettled}
            >
              {closingLoan ? "Closing…" : "Close Loan"}
            </Button>
          </div>
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-2.5 md:grid-cols-2 md:gap-4 xl:grid-cols-4">
        <Card size="sm">
          <CardContent className="flex min-w-0 flex-col gap-1">
            <p className="truncate text-label text-muted-foreground">
              Loans Outstanding
            </p>
            <p
              className="min-w-0 truncate text-metric tabular-nums"
              title={seesMoney ? formatMoney(kpis.outstanding) : undefined}
            >
              <Money value={kpis.outstanding} />
            </p>
            <p className="truncate text-caption text-muted-foreground">
              Loans Payable on Balance Sheet
            </p>
          </CardContent>
        </Card>

        <Card size="sm">
          <CardContent className="flex min-w-0 flex-col gap-1">
            <p className="truncate text-label text-muted-foreground">
              Active Loans
            </p>
            <p
              className="min-w-0 truncate text-metric tabular-nums"
              title={`${kpis.activeCount} active, ${kpis.closedCount} closed`}
            >
              {kpis.activeCount}
            </p>
            <p className="truncate text-caption text-muted-foreground">
              {kpis.closedCount} Closed
            </p>
          </CardContent>
        </Card>

        <Card size="sm">
          <CardContent className="flex min-w-0 flex-col gap-1">
            <p className="truncate text-label text-muted-foreground">
              Principal Repaid ({kpis.fiscalYear})
            </p>
            <p
              className="min-w-0 truncate text-metric tabular-nums"
              title={seesMoney ? formatMoney(kpis.principalRepaidYtd) : undefined}
            >
              <Money value={kpis.principalRepaidYtd} />
            </p>
            <p className="truncate text-caption text-muted-foreground">
              Liability reduction · Not an expense
            </p>
          </CardContent>
        </Card>

        <Card size="sm">
          <CardContent className="flex min-w-0 flex-col gap-1">
            <p className="truncate text-label text-muted-foreground">
              Interest Paid ({kpis.fiscalYear})
            </p>
            <p
              className="min-w-0 truncate text-metric tabular-nums"
              title={seesMoney ? formatMoney(kpis.interestPaidYtd) : undefined}
            >
              <Money value={kpis.interestPaidYtd} />
            </p>
            <p className="truncate text-caption text-muted-foreground">
              Finance Cost in Admin Expense
            </p>
          </CardContent>
        </Card>
      </div>

      <ListSearch
        query={query}
        onQueryChange={setQuery}
        placeholder="Search lender, reference, type, or amount"
      />

      <DataList
        columns={loanColumns}
        rows={error ? [] : loans}
        rowKey={(loan) => loan.id}
        sort={sort}
        onSort={(key) => {
          const next = toggleSort(sort, key)
          setParams(sortQueryParams(next, defaultLoanSort))
        }}
        visibility={visibility}
        error={error}
        emptyMessage={
          query.trim() ? "No Matching Loans." : "No Loans Recorded Yet."
        }
        emptyState={
          !query.trim()
            ? {
                kind: "none",
                action: canAdd ? (
                  <Button
                    type="button"
                    className="pointer-coarse:h-11"
                    onClick={() => openLoanForm(null)}
                  >
                    <Plus aria-hidden="true" data-icon="inline-start" />
                    Add Loan
                  </Button>
                ) : undefined,
              }
            : {
                kind: "filtered",
                onClearFilters: () => setParams({ q: null }),
              }
        }
        rangeText={rangeLabel(
          rangeStart,
          rangeEnd,
          effectiveTotal,
          "loan",
          "loans",
        )}
        totalCount={effectiveTotal}
        pageSize={{
          value: pageSize,
          options: SERVER_PAGE_SIZES,
          onChange: (n) =>
            setParams({ size: pageSizeQueryValue(n, LIST_PAGE_SIZE) }),
        }}
        hidePagination
        mobileItem={(loan) => ({
          title: (
            <Link href={`/accounts/loans/${loan.id}`} prefetch={false}>
              {loan.lenderName}
            </Link>
          ),
          value: <StatusBadge status={loan.status} />,
          subtitle: [
            loanTypeLabel(loan.loanType),
            loan.reference || null,
            loan.startDate ? formatIsoDate(loan.startDate) : null,
          ]
            .filter(Boolean)
            .join(" · "),
          meta: (
            <Money
              value={loan.outstanding}
              className="tabular-nums"
            />
          ),
        })}
        renderCell={(loan, columnId) => (
          <LoanCell loan={loan} columnId={columnId} />
        )}
        renderActions={(loan) => (
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="pointer-coarse:size-11"
                  aria-label={`Actions for ${loan.lenderName}`}
                />
              }
            >
              <MoreHorizontal aria-hidden="true" className="size-4" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuItem
                nativeButton={false}
                render={
                  <Link href={`/accounts/loans/${loan.id}`} prefetch={false} />
                }
              >
                Open Loan
              </DropdownMenuItem>
              {canAdd && loan.status === "active" && loan.outstanding > 0 ? (
                <DropdownMenuItem onClick={() => openRepayment(loan.id)}>
                  Record Repayment
                </DropdownMenuItem>
              ) : null}
              {canEdit ? (
                <DropdownMenuItem onClick={() => openLoanForm(loan)}>
                  <Pencil aria-hidden="true" />
                  Edit Loan
                </DropdownMenuItem>
              ) : null}
              {canDelete ? (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    variant="destructive"
                    onClick={() => {
                      setDeleteError(null)
                      setPendingDelete(loan)
                      setDeleteOpen(true)
                    }}
                  >
                    <Trash2 aria-hidden="true" />
                    Delete
                  </DropdownMenuItem>
                </>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      />

      {pager}

      <LoanFormDialog
        key={`loan-${loanDialogSession}`}
        open={loanDialogOpen}
        onOpenChange={setLoanDialogOpen}
        loan={editingLoan}
        lenders={lenders}
        bankAccounts={bankAccounts}
        paymentMethods={paymentMethods}
      />

      <LoanRepaymentDialog
        key={`repay-${repaymentSession}`}
        open={repaymentOpen}
        onOpenChange={setRepaymentOpen}
        activeLoans={activeLoans}
        defaultLoanId={repaymentLoanId}
        entry={null}
        bankAccounts={bankAccounts}
        paymentMethods={paymentMethods}
        onSettled={(settled) => {
          setCloseError(null)
          setSettledPrompt(settled)
        }}
      />

      <DeleteConfirmDialog
        open={deleteOpen}
        onOpenChange={(nextOpen) => {
          if (nextOpen || deleting) return
          setDeleteOpen(false)
          setDeleteError(null)
        }}
        title="Delete Loan"
        itemName={pendingDelete?.lenderName}
        error={deleteError}
        pending={deleting}
        confirmKey={pendingDelete?.id}
        onConfirm={confirmDelete}
      />
    </div>
  )
}

function LoanCell({
  loan,
  columnId,
}: {
  loan: LoanRow
  columnId: LoanColumnId
}) {
  switch (columnId) {
    case "lenderName":
      return (
        <div className="flex min-w-0 flex-col">
          <Link
            href={`/accounts/loans/${loan.id}`}
            prefetch={false}
            className="min-w-0 truncate text-ui font-semibold underline-offset-4 hover:underline"
            title={loan.lenderName}
          >
            {loan.lenderName}
          </Link>
          {loan.reference ? (
            <span
              className="min-w-0 truncate text-caption text-muted-foreground"
              title={loan.reference}
            >
              {loan.reference}
            </span>
          ) : null}
        </div>
      )
    case "loanType":
      return <Badge variant="outline">{loanTypeLabel(loan.loanType)}</Badge>
    case "startDate":
      return <span>{formatIsoDate(loan.startDate)}</span>
    case "principal":
      return <Money value={loan.principal} />
    case "principalRepaid":
      return <Money value={loan.principalRepaid} />
    case "outstanding":
      return (
        <Money
          value={loan.outstanding}
          className="font-semibold"
        />
      )
    case "lastRepaymentOn":
      return loan.lastRepaymentOn ? (
        <span>{formatIsoDate(loan.lastRepaymentOn)}</span>
      ) : (
        <span className="text-muted-foreground">—</span>
      )
    case "status":
      return <StatusBadge status={loan.status} />
  }
}
