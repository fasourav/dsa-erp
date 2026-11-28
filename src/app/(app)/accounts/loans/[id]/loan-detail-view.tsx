"use client"

import {
  CheckCircle2,
  MoreHorizontal,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
} from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useMemo, useState, useTransition } from "react"

import {
  closeLoan,
  deleteLoan,
  deleteLoanEntry,
  reopenLoan,
} from "@/app/(app)/accounts/loans/actions"
import { LoanDisbursementDialog } from "@/app/(app)/accounts/loans/loan-disbursement-dialog"
import { LoanFormDialog } from "@/app/(app)/accounts/loans/loan-form-dialog"
import { LoanRepaymentDialog } from "@/app/(app)/accounts/loans/loan-repayment-dialog"
import { useCan, useSeesMoney } from "@/components/access-provider"
import { DataList } from "@/components/data-list"
import { DeleteConfirmDialog } from "@/components/delete-confirm-dialog"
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import type { BankAccountChoice } from "@/lib/bank-account"
import { formatIsoDate, formatMoney } from "@/lib/format"
import {
  paginateRows,
  rangeLabel,
  toggleSort,
  type SortState,
} from "@/lib/list-paging"
import {
  computeLoanSchedule,
  defaultLoanEntrySort,
  loanEntryColumns,
  loanEntryKindLabel,
  loanTypeLabel,
  roundMoney,
  sortLoanEntries,
  type ActiveLoanOption,
  type LenderOption,
  type LoanEntryColumnId,
  type LoanEntryRow,
  type LoanRow,
  type ScheduleInstallment,
} from "@/lib/loans"
import { moneyCents } from "@/lib/payment-status"
import { todayIsoDate } from "@/lib/project-validation"
import { savedToast } from "@/lib/saved"

export function LoanDetailView({
  loan,
  entries,
  lenders,
  activeLoans,
  bankAccounts,
  paymentMethods,
  error,
}: {
  loan: LoanRow | null
  entries: LoanEntryRow[]
  lenders: LenderOption[]
  activeLoans: ActiveLoanOption[]
  bankAccounts: BankAccountChoice[]
  paymentMethods: string[]
  error: string | null
}) {
  const router = useRouter()
  const seesMoney = useSeesMoney()
  const canAdd = useCan("loans", "add")
  const canEdit = useCan("loans", "edit")
  const canDelete = useCan("loans", "delete")

  const [sort, setSort] = useState<SortState<LoanEntryColumnId>>(
    defaultLoanEntrySort,
  )
  const [page, setPage] = useState(1)

  const [editLoanOpen, setEditLoanOpen] = useState(false)
  const [editLoanSession, setEditLoanSession] = useState(0)

  const [disbursementOpen, setDisbursementOpen] = useState(false)
  const [editingDisbursement, setEditingDisbursement] =
    useState<LoanEntryRow | null>(null)
  const [disbursementSession, setDisbursementSession] = useState(0)

  const [repaymentOpen, setRepaymentOpen] = useState(false)
  const [editingRepayment, setEditingRepayment] =
    useState<LoanEntryRow | null>(null)
  const [repaymentSession, setRepaymentSession] = useState(0)

  const [settledBanner, setSettledBanner] = useState(false)
  const [statusPending, startStatusTransition] = useTransition()
  const [statusError, setStatusError] = useState<string | null>(null)

  const [deleteLoanOpen, setDeleteLoanOpen] = useState(false)
  const [deleteLoanError, setDeleteLoanError] = useState<string | null>(null)
  const [deletingLoan, startDeleteLoan] = useTransition()

  const [deleteEntryOpen, setDeleteEntryOpen] = useState(false)
  const [pendingDeleteEntry, setPendingDeleteEntry] =
    useState<LoanEntryRow | null>(null)
  const [deleteEntryError, setDeleteEntryError] = useState<string | null>(null)
  const [deletingEntry, startDeleteEntry] = useTransition()

  const sortedEntries = useMemo(
    () => sortLoanEntries(entries, sort),
    [entries, sort],
  )
  const pagedEntries = paginateRows(sortedEntries, page)
  const today = todayIsoDate()

  const schedule = useMemo(
    () =>
      loan
        ? computeLoanSchedule({
            principal: loan.principal,
            interestRate: loan.interestRate,
            termMonths: loan.termMonths,
            startDate: loan.startDate,
            principalRepaid: loan.principalRepaid,
            todayIso: today,
          })
        : null,
    [loan, today],
  )

  if (!loan) {
    return (
      <div className="flex flex-col gap-3.5">
        <PageHeader
          title="Loan"
          breadcrumbs={[
            { label: "Loans", href: "/accounts/loans" },
            { label: "Not Found" },
          ]}
        />
        <Card>
          <CardContent className="flex flex-col gap-3 py-6">
            <p role="alert" className="text-sm text-destructive">
              {error ?? "That loan could not be found."}
            </p>
            <Button
              variant="outline"
              className="w-fit pointer-coarse:h-11"
              nativeButton={false}
              render={<Link href="/accounts/loans" prefetch={false} />}
            >
              Back to Loans
            </Button>
          </CardContent>
        </Card>
      </div>
    )
  }

  const currentLoan = loan

  const fixedActiveOption: ActiveLoanOption = {
    id: currentLoan.id,
    lenderName: currentLoan.lenderName,
    loanType: currentLoan.loanType,
    reference: currentLoan.reference,
    principal: currentLoan.principal,
    disbursed: currentLoan.disbursed,
    principalRepaid: currentLoan.principalRepaid,
    outstanding: currentLoan.outstanding,
    startDate: currentLoan.startDate,
    interestRate: currentLoan.interestRate,
    termMonths: currentLoan.termMonths,
  }

  const repaidPercent =
    currentLoan.disbursed > 0
      ? Math.min(
          100,
          Math.max(
            0,
            Math.round(
              (currentLoan.principalRepaid / currentLoan.disbursed) * 100,
            ),
          ),
        )
      : 0
  const remainingToDisburse = roundMoney(
    Math.max(0, currentLoan.principal - currentLoan.disbursed),
  )
  const isZeroOutstanding = moneyCents(currentLoan.outstanding) === 0

  function openEditLoan() {
    setEditLoanSession((s) => s + 1)
    setEditLoanOpen(true)
  }

  function openDisbursement(entry: LoanEntryRow | null) {
    setEditingDisbursement(entry)
    setDisbursementSession((s) => s + 1)
    setDisbursementOpen(true)
  }

  function openRepayment(entry: LoanEntryRow | null) {
    setEditingRepayment(entry)
    setRepaymentSession((s) => s + 1)
    setRepaymentOpen(true)
  }

  function handleStatusChange(target: "active" | "closed") {
    setStatusError(null)
    startStatusTransition(async () => {
      const result =
        target === "closed"
          ? await closeLoan(currentLoan.id, currentLoan.updatedAt)
          : await reopenLoan(currentLoan.id, currentLoan.updatedAt)
      if (result.error) {
        setStatusError(result.error)
        return
      }
      setSettledBanner(false)
      savedToast()
    })
  }

  function confirmDeleteLoan() {
    startDeleteLoan(async () => {
      try {
        const result = await deleteLoan(currentLoan.id)
        if (result.error) {
          setDeleteLoanError(result.error)
          return
        }
        setDeleteLoanOpen(false)
        router.push("/accounts/loans")
      } catch {
        setDeleteLoanError("Could not delete this loan.")
      }
    })
  }

  function confirmDeleteEntry() {
    if (!pendingDeleteEntry) return
    const id = pendingDeleteEntry.id
    startDeleteEntry(async () => {
      try {
        const result = await deleteLoanEntry(id)
        if (result.error) {
          setDeleteEntryError(result.error)
          return
        }
        setDeleteEntryOpen(false)
        setDeleteEntryError(null)
      } catch {
        setDeleteEntryError("Could not delete this entry.")
      }
    })
  }

  return (
    <div className="flex flex-col gap-3.5">
      <PageHeader
        title={
          <Link
            href={`/accounts/loans/lenders/${currentLoan.lenderId}`}
            prefetch={false}
            className="underline-offset-4 hover:underline"
          >
            {currentLoan.lenderName}
          </Link>
        }
        breadcrumbs={[
          { label: "Loans", href: "/accounts/loans" },
          {
            label: currentLoan.lenderName,
            href: `/accounts/loans/lenders/${currentLoan.lenderId}`,
          },
          {
            label:
              currentLoan.reference ||
              `Loan · ${formatIsoDate(currentLoan.startDate)}`,
          },
        ]}
        description={
          <span className="inline-flex flex-wrap items-center gap-2">
            <Badge variant="outline">
              {loanTypeLabel(currentLoan.loanType)}
            </Badge>
            <StatusBadge status={currentLoan.status} />
            {currentLoan.reference ? (
              <span>Ref: {currentLoan.reference}</span>
            ) : null}
          </span>
        }
        className="mb-0 md:mb-2"
        actions={
          <>
            {canEdit ? (
              <Button
                type="button"
                variant="outline"
                className="pointer-coarse:h-11"
                onClick={openEditLoan}
              >
                <Pencil aria-hidden="true" data-icon="inline-start" />
                Edit Loan
              </Button>
            ) : null}

            {canAdd && currentLoan.status === "active" ? (
              <Button
                type="button"
                variant="outline"
                className="pointer-coarse:h-11"
                disabled={moneyCents(remainingToDisburse) <= 0}
                title={
                  moneyCents(remainingToDisburse) <= 0
                    ? "Full principal has already been received."
                    : undefined
                }
                onClick={() => openDisbursement(null)}
              >
                <Plus aria-hidden="true" data-icon="inline-start" />
                Record Disbursement
              </Button>
            ) : null}

            {canAdd && currentLoan.status === "active" ? (
              <Button
                type="button"
                className="pointer-coarse:h-11"
                disabled={isZeroOutstanding}
                title={
                  isZeroOutstanding
                    ? "No outstanding principal to repay."
                    : undefined
                }
                onClick={() => openRepayment(null)}
              >
                <Plus aria-hidden="true" data-icon="inline-start" />
                Record Repayment
              </Button>
            ) : null}

            {canEdit && currentLoan.status === "active" && isZeroOutstanding ? (
              <Button
                type="button"
                variant="outline"
                className="pointer-coarse:h-11"
                disabled={statusPending}
                onClick={() => handleStatusChange("closed")}
              >
                <CheckCircle2 aria-hidden="true" data-icon="inline-start" />
                {statusPending ? "Closing…" : "Close Loan"}
              </Button>
            ) : null}

            {canEdit && currentLoan.status === "closed" ? (
              <Button
                type="button"
                variant="outline"
                className="pointer-coarse:h-11"
                disabled={statusPending}
                onClick={() => handleStatusChange("active")}
              >
                <RotateCcw aria-hidden="true" data-icon="inline-start" />
                {statusPending ? "Reopening…" : "Reopen"}
              </Button>
            ) : null}

            {canDelete ? (
              <Button
                type="button"
                variant="outline"
                className="text-destructive pointer-coarse:h-11"
                onClick={() => {
                  setDeleteLoanError(null)
                  setDeleteLoanOpen(true)
                }}
              >
                <Trash2 aria-hidden="true" data-icon="inline-start" />
                Delete Loan
              </Button>
            ) : null}
          </>
        }
      />

      {statusError ? (
        <p role="alert" className="px-1 text-sm text-destructive md:px-0">
          {statusError}
        </p>
      ) : null}

      {settledBanner && currentLoan.status === "active" && isZeroOutstanding && canEdit ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-fill px-4 py-3"
        >
          <div className="min-w-0">
            <p className="text-ui font-semibold">
              Outstanding principal is now ৳0.
            </p>
            <p className="text-caption text-muted-foreground">
              Would you like to mark this loan closed?
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="pointer-coarse:h-11"
              disabled={statusPending}
              onClick={() => setSettledBanner(false)}
            >
              Later
            </Button>
            <Button
              type="button"
              size="sm"
              className="pointer-coarse:h-11"
              disabled={statusPending}
              onClick={() => handleStatusChange("closed")}
            >
              {statusPending ? "Closing…" : "Close Loan"}
            </Button>
          </div>
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-2.5 md:grid-cols-2 md:gap-4 xl:grid-cols-4">
        <Card size="sm">
          <CardContent className="flex min-w-0 flex-col gap-1">
            <p className="truncate text-label text-muted-foreground">
              Outstanding
            </p>
            <p
              className="min-w-0 truncate text-metric tabular-nums"
              title={seesMoney ? formatMoney(currentLoan.outstanding) : undefined}
            >
              <Money value={currentLoan.outstanding} />
            </p>
            <div className="mt-1 flex items-center gap-2">
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-fill-strong">
                <div
                  className="h-full rounded-full bg-primary"
                  style={{ width: `${repaidPercent}%` }}
                />
              </div>
              <span className="shrink-0 text-caption text-muted-foreground tabular-nums">
                {repaidPercent}% repaid
              </span>
            </div>
          </CardContent>
        </Card>

        <Card size="sm">
          <CardContent className="flex min-w-0 flex-col gap-1">
            <p className="truncate text-label text-muted-foreground">
              Received
            </p>
            <p
              className="min-w-0 truncate text-metric tabular-nums"
              title={seesMoney ? formatMoney(currentLoan.disbursed) : undefined}
            >
              <Money value={currentLoan.disbursed} />
            </p>
            <p
              className="min-w-0 truncate text-caption text-muted-foreground"
              title={seesMoney ? `Sanctioned principal: ${formatMoney(currentLoan.principal)}` : undefined}
            >
              of <Money value={currentLoan.principal} /> principal
            </p>
          </CardContent>
        </Card>

        <Card size="sm">
          <CardContent className="flex min-w-0 flex-col gap-1">
            <p className="truncate text-label text-muted-foreground">
              Principal Repaid
            </p>
            <p
              className="min-w-0 truncate text-metric tabular-nums"
              title={seesMoney ? formatMoney(currentLoan.principalRepaid) : undefined}
            >
              <Money value={currentLoan.principalRepaid} />
            </p>
            <p className="truncate text-caption text-muted-foreground">
              {currentLoan.lastRepaymentOn
                ? `Last: ${formatIsoDate(currentLoan.lastRepaymentOn)}`
                : "No repayments yet"}
            </p>
          </CardContent>
        </Card>

        <Card size="sm">
          <CardContent className="flex min-w-0 flex-col gap-1">
            <p className="truncate text-label text-muted-foreground">
              Interest Paid
            </p>
            <p
              className="min-w-0 truncate text-metric tabular-nums"
              title={seesMoney ? formatMoney(currentLoan.interestPaid) : undefined}
            >
              <Money value={currentLoan.interestPaid} />
            </p>
            <p className="truncate text-caption text-muted-foreground">
              Finance Cost in P&amp;L
            </p>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 md:gap-4">
        <Card className="min-w-0 gap-0 p-4 md:px-6 md:py-5">
          <h2 className="mb-3 text-panel-title font-bold md:font-strong">
            Loan Details
          </h2>
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2.5 text-label">
            <div>
              <dt className="text-caption text-muted-foreground">Start Date</dt>
              <dd className="font-semibold">
                {formatIsoDate(currentLoan.startDate)}
              </dd>
            </div>
            <div>
              <dt className="text-caption text-muted-foreground">Type</dt>
              <dd className="font-semibold">
                {loanTypeLabel(currentLoan.loanType)}
              </dd>
            </div>
            <div>
              <dt className="text-caption text-muted-foreground">
                Interest Rate
              </dt>
              <dd className="font-semibold tabular-nums">
                {currentLoan.interestRate !== null
                  ? `${currentLoan.interestRate}% p.a.`
                  : "Not set"}
              </dd>
            </div>
            <div>
              <dt className="text-caption text-muted-foreground">Term</dt>
              <dd className="font-semibold tabular-nums">
                {currentLoan.termMonths !== null
                  ? `${currentLoan.termMonths} months`
                  : "Not set"}
              </dd>
            </div>
            {currentLoan.reference ? (
              <div className="col-span-2">
                <dt className="text-caption text-muted-foreground">
                  Reference
                </dt>
                <dd className="min-w-0 truncate font-semibold">
                  {currentLoan.reference}
                </dd>
              </div>
            ) : null}
            {currentLoan.notes ? (
              <div className="col-span-2">
                <dt className="text-caption text-muted-foreground">Notes</dt>
                <dd className="whitespace-pre-wrap text-foreground">
                  {currentLoan.notes}
                </dd>
              </div>
            ) : null}
          </dl>
        </Card>

        <Card className="min-w-0 gap-0 p-4 md:px-6 md:py-5">
          <h2 className="mb-3 text-panel-title font-bold md:font-strong">
            How It Posts
          </h2>
          <ul className="flex flex-col gap-2 text-label text-muted-foreground">
            <li>
              <span className="font-semibold text-foreground">
                Disbursement:
              </span>{" "}
              posts one bank inflow (<span className="font-medium">Loan Received</span>)
              and increases <span className="font-medium">Loans Payable</span> on
              the Balance Sheet.
            </li>
            <li>
              <span className="font-semibold text-foreground">
                Principal repaid:
              </span>{" "}
              reduces <span className="font-medium">Loans Payable</span>. Never
              counted as an expense, revenue, or owner withdrawal.
            </li>
            <li>
              <span className="font-semibold text-foreground">
                Interest paid:
              </span>{" "}
              included in the same single bank outflow (<span className="font-medium">Loan Repayment</span>)
              and counted as <span className="font-medium">Finance Cost</span>{" "}
              under <span className="font-medium">Admin Expense</span> in P&amp;L
              and Dashboard.
            </li>
          </ul>
        </Card>
      </div>

      <Tabs defaultValue="entries" className="min-w-0">
        <TabsList>
          <TabsTrigger value="entries">
            Disbursements &amp; Repayments ({entries.length})
          </TabsTrigger>
          <TabsTrigger value="schedule">Schedule (Estimate)</TabsTrigger>
        </TabsList>

        <TabsContent value="entries" className="flex flex-col gap-3">
          <DataList
            columns={loanEntryColumns}
            rows={pagedEntries.rows}
            rowKey={(item) => item.id}
            sort={sort}
            onSort={(key) => {
              setSort(toggleSort(sort, key))
              setPage(1)
            }}
            visibility={{}}
            error={null}
            currentPage={pagedEntries.currentPage}
            pageCount={pagedEntries.pageCount}
            onPageChange={setPage}
            emptyMessage="No Disbursements Or Repayments Yet."
            emptyState={{
              kind: "none",
              action:
                canAdd && currentLoan.status === "active" && moneyCents(remainingToDisburse) > 0 ? (
                  <Button
                    type="button"
                    className="pointer-coarse:h-11"
                    onClick={() => openDisbursement(null)}
                  >
                    <Plus aria-hidden="true" data-icon="inline-start" />
                    Record Disbursement
                  </Button>
                ) : undefined,
            }}
            rangeText={rangeLabel(
              pagedEntries.rangeStart,
              pagedEntries.rangeEnd,
              pagedEntries.total,
              "entry",
              "entries",
            )}
            mobileItem={(item) => ({
              title: loanEntryKindLabel(item.kind),
              value: (
                <span
                  className={
                    item.kind === "disbursement"
                      ? "text-success tabular-nums"
                      : "text-destructive tabular-nums"
                  }
                >
                  {item.kind === "disbursement" ? "+" : "−"}
                  <Money value={item.amount} />
                </span>
              ),
              subtitle: [
                formatIsoDate(item.entryDate),
                item.bankAccountName || null,
                item.paymentMethod || null,
              ]
                .filter(Boolean)
                .join(" · "),
              detail:
                item.kind === "repayment" && item.interestAmount > 0
                  ? `Principal ${formatMoney(item.principalAmount)} · Interest ${formatMoney(item.interestAmount)}`
                  : item.notes || undefined,
            })}
            renderCell={(item, columnId) => (
              <EntryCell item={item} columnId={columnId} />
            )}
            renderActions={
              canEdit || canDelete
                ? (item) => (
                    <DropdownMenu>
                      <DropdownMenuTrigger
                        render={
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="pointer-coarse:size-11"
                            aria-label={`Actions for ${loanEntryKindLabel(item.kind)} on ${item.entryDate}`}
                          />
                        }
                      >
                        <MoreHorizontal aria-hidden="true" className="size-4" />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-48">
                        {canEdit ? (
                          <DropdownMenuItem
                            onClick={() =>
                              item.kind === "disbursement"
                                ? openDisbursement(item)
                                : openRepayment(item)
                            }
                          >
                            <Pencil aria-hidden="true" />
                            Edit
                          </DropdownMenuItem>
                        ) : null}
                        {canEdit && canDelete ? <DropdownMenuSeparator /> : null}
                        {canDelete ? (
                          <DropdownMenuItem
                            variant="destructive"
                            onClick={() => {
                              setDeleteEntryError(null)
                              setPendingDeleteEntry(item)
                              setDeleteEntryOpen(true)
                            }}
                          >
                            <Trash2 aria-hidden="true" />
                            Delete
                          </DropdownMenuItem>
                        ) : null}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )
                : undefined
            }
          />
        </TabsContent>

        <TabsContent value="schedule">
          {!schedule ? (
            <Card className="p-5">
              <p className="text-sm text-muted-foreground">
                Set both an annual interest rate (use 0 for an interest-free
                schedule) and a term in months on this loan to view an estimated
                reducing-balance EMI schedule. Schedule figures are calculated in
                the browser for planning only and are never saved to the
                database.
              </p>
            </Card>
          ) : (
            <div className="flex flex-col gap-3">
              <div className="grid grid-cols-2 gap-2.5 md:grid-cols-3 md:gap-4">
                <Card size="sm">
                  <CardContent className="flex min-w-0 flex-col gap-1">
                    <p className="truncate text-label text-muted-foreground">
                      Estimated Monthly EMI
                    </p>
                    <p
                      className="min-w-0 truncate text-metric tabular-nums"
                      title={seesMoney ? formatMoney(schedule.monthlyEmi) : undefined}
                    >
                      <Money value={schedule.monthlyEmi} />
                    </p>
                  </CardContent>
                </Card>
                <Card size="sm">
                  <CardContent className="flex min-w-0 flex-col gap-1">
                    <p className="truncate text-label text-muted-foreground">
                      Estimated Total Interest
                    </p>
                    <p
                      className="min-w-0 truncate text-metric tabular-nums"
                      title={seesMoney ? formatMoney(schedule.totalInterest) : undefined}
                    >
                      <Money value={schedule.totalInterest} />
                    </p>
                  </CardContent>
                </Card>
                <Card size="sm" className="col-span-2 md:col-span-1">
                  <CardContent className="flex min-w-0 flex-col gap-1">
                    <p className="truncate text-label text-muted-foreground">
                      Estimated Total Payable
                    </p>
                    <p
                      className="min-w-0 truncate text-metric tabular-nums"
                      title={seesMoney ? formatMoney(schedule.totalPayable) : undefined}
                    >
                      <Money value={schedule.totalPayable} />
                    </p>
                  </CardContent>
                </Card>
              </div>

              <p className="px-1 text-caption text-muted-foreground md:px-0">
                Reducing-balance estimate from {formatIsoDate(currentLoan.startDate)} (display only; actual books follow recorded repayments).
              </p>

              {/* Mobile cards */}
              <div className="overflow-hidden rounded-card glass-panel lg:hidden">
                <ul>
                  {schedule.rows.map((row) => (
                    <li
                      key={row.installment}
                      className="relative flex flex-col gap-1 px-4 py-3 not-first:border-t not-first:border-border"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-ui font-semibold">
                          #{row.installment} · {formatIsoDate(row.dueDate)}
                        </span>
                        <ScheduleBadge status={row.status} />
                      </div>
                      <div className="flex items-center justify-between gap-2 text-label text-muted-foreground">
                        <span>
                          P: <Money value={row.principal} /> · I:{" "}
                          <Money value={row.interest} />
                        </span>
                        <span className="font-semibold text-foreground tabular-nums">
                          <Money value={row.payment} />
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Desktop table */}
              <div className="hidden overflow-hidden rounded-card glass-panel lg:block">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="pl-5">#</TableHead>
                      <TableHead>Due Date</TableHead>
                      <TableHead className="text-right">Opening</TableHead>
                      <TableHead className="text-right">Installment</TableHead>
                      <TableHead className="text-right">Principal</TableHead>
                      <TableHead className="text-right">Interest</TableHead>
                      <TableHead className="text-right">Closing</TableHead>
                      <TableHead className="pr-5">Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {schedule.rows.map((row) => (
                      <TableRow key={row.installment}>
                        <TableCell className="pl-5 tabular-nums">
                          {row.installment}
                        </TableCell>
                        <TableCell>{formatIsoDate(row.dueDate)}</TableCell>
                        <TableCell className="text-right tabular-nums">
                          <Money value={row.openingBalance} />
                        </TableCell>
                        <TableCell className="text-right font-semibold tabular-nums">
                          <Money value={row.payment} />
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          <Money value={row.principal} />
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          <Money value={row.interest} />
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          <Money value={row.closingBalance} />
                        </TableCell>
                        <TableCell className="pr-5">
                          <ScheduleBadge status={row.status} />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </div>
          )}
        </TabsContent>
      </Tabs>

      <LoanFormDialog
        key={`edit-loan-${editLoanSession}`}
        open={editLoanOpen}
        onOpenChange={setEditLoanOpen}
        loan={currentLoan}
        lenders={lenders}
        bankAccounts={bankAccounts}
        paymentMethods={paymentMethods}
      />

      <LoanDisbursementDialog
        key={`disb-${disbursementSession}`}
        open={disbursementOpen}
        onOpenChange={setDisbursementOpen}
        loan={currentLoan}
        entry={editingDisbursement}
        bankAccounts={bankAccounts}
        paymentMethods={paymentMethods}
      />

      <LoanRepaymentDialog
        key={`repay-detail-${repaymentSession}`}
        open={repaymentOpen}
        onOpenChange={setRepaymentOpen}
        activeLoans={activeLoans}
        fixedLoan={fixedActiveOption}
        entry={editingRepayment}
        bankAccounts={bankAccounts}
        paymentMethods={paymentMethods}
        onSettled={() => setSettledBanner(true)}
      />

      <DeleteConfirmDialog
        open={deleteLoanOpen}
        onOpenChange={(nextOpen) => {
          if (nextOpen || deletingLoan) return
          setDeleteLoanOpen(false)
          setDeleteLoanError(null)
        }}
        title="Delete Loan"
        itemName={currentLoan.lenderName}
        error={deleteLoanError}
        pending={deletingLoan}
        confirmKey={currentLoan.id}
        onConfirm={confirmDeleteLoan}
      />

      <DeleteConfirmDialog
        open={deleteEntryOpen}
        onOpenChange={(nextOpen) => {
          if (nextOpen || deletingEntry) return
          setDeleteEntryOpen(false)
          setDeleteEntryError(null)
        }}
        title="Delete Loan Entry"
        itemName={
          pendingDeleteEntry
            ? `${loanEntryKindLabel(pendingDeleteEntry.kind)} on ${formatIsoDate(pendingDeleteEntry.entryDate)}`
            : undefined
        }
        error={deleteEntryError}
        pending={deletingEntry}
        confirmKey={pendingDeleteEntry?.id}
        onConfirm={confirmDeleteEntry}
      />
    </div>
  )
}

function EntryCell({
  item,
  columnId,
}: {
  item: LoanEntryRow
  columnId: LoanEntryColumnId
}) {
  switch (columnId) {
    case "entryDate":
      return <span>{formatIsoDate(item.entryDate)}</span>
    case "kind":
      return (
        <Badge variant={item.kind === "disbursement" ? "success" : "outline"}>
          {loanEntryKindLabel(item.kind)}
        </Badge>
      )
    case "bankAccountName":
      return (
        <span className="font-medium">
          {item.bankAccountName || "—"}
          {item.paymentMethod ? (
            <span className="text-muted-foreground">
              {" "}
              · {item.paymentMethod}
            </span>
          ) : null}
        </span>
      )
    case "principalAmount":
      return <Money value={item.principalAmount} />
    case "interestAmount":
      return item.kind === "repayment" ? (
        <Money value={item.interestAmount} />
      ) : (
        <span className="text-muted-foreground">—</span>
      )
    case "amount":
      return (
        <span
          className={
            item.kind === "disbursement"
              ? "font-semibold text-success tabular-nums"
              : "font-semibold text-destructive tabular-nums"
          }
        >
          {item.kind === "disbursement" ? "+" : "−"}
          <Money value={item.amount} />
        </span>
      )
    case "notes":
      return item.notes ? (
        <span className="min-w-0 truncate" title={item.notes}>
          {item.notes}
        </span>
      ) : (
        <span className="text-muted-foreground">—</span>
      )
  }
}

function ScheduleBadge({ status }: { status: ScheduleInstallment["status"] }) {
  switch (status) {
    case "paid":
      return <Badge variant="success">Paid</Badge>
    case "due":
      return <Badge variant="warning">Due</Badge>
    case "upcoming":
      return <Badge variant="neutral">Upcoming</Badge>
  }
}
