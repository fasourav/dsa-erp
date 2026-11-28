"use client"

import { Pencil, Plus } from "lucide-react"
import Link from "next/link"
import { useMemo, useState } from "react"

import { LenderFormDialog } from "@/app/(app)/accounts/loans/lenders/lender-form-dialog"
import { LoanFormDialog } from "@/app/(app)/accounts/loans/loan-form-dialog"
import { useCan, useSeesMoney } from "@/components/access-provider"
import { DataList } from "@/components/data-list"
import { Money } from "@/components/money"
import { PageHeader } from "@/components/page-header"
import { StatusBadge } from "@/components/status-badge"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import type { BankAccountChoice } from "@/lib/bank-account"
import { compareText, formatIsoDate, formatMoney } from "@/lib/format"
import {
  rangeLabel,
  toggleSort,
  type ListColumn,
  type SortState,
} from "@/lib/list-paging"
import {
  lenderStatusValue,
  loanEntryKindLabel,
  loanTypeLabel,
  type LenderOption,
  type LenderRow,
  type LenderStatementLine,
  type LoanRow,
} from "@/lib/loans"

type LenderLoanColumnId =
  | "startDate"
  | "reference"
  | "principal"
  | "disbursed"
  | "principalRepaid"
  | "outstanding"
  | "status"

const lenderLoanColumns: readonly ListColumn<LenderLoanColumnId>[] = [
  { id: "startDate", label: "Start Date", align: "left", locked: true },
  { id: "reference", label: "Reference", align: "left", locked: false },
  { id: "principal", label: "Principal", align: "right", locked: false },
  { id: "disbursed", label: "Received", align: "right", locked: false },
  { id: "principalRepaid", label: "Repaid", align: "right", locked: false },
  { id: "outstanding", label: "Outstanding", align: "right", locked: true },
  { id: "status", label: "Status", align: "left", locked: false },
]

const defaultLenderLoanSort: SortState<LenderLoanColumnId> = {
  key: "startDate",
  direction: "desc",
}

function sortLenderLoans(
  rows: readonly LoanRow[],
  sort: SortState<LenderLoanColumnId>,
): LoanRow[] {
  const dir = sort.direction === "asc" ? 1 : -1
  return [...rows].sort((left, right) => {
    let primary = 0
    switch (sort.key) {
      case "startDate":
        primary = left.startDate.localeCompare(right.startDate)
        break
      case "reference":
        primary = compareText(left.reference, right.reference)
        break
      case "principal":
        primary = left.principal - right.principal
        break
      case "disbursed":
        primary = left.disbursed - right.disbursed
        break
      case "principalRepaid":
        primary = left.principalRepaid - right.principalRepaid
        break
      case "outstanding":
        primary = left.outstanding - right.outstanding
        break
      case "status":
        primary = compareText(left.status, right.status)
        break
    }
    if (primary !== 0) return primary * dir
    const byStart = right.startDate.localeCompare(left.startDate)
    if (byStart !== 0) return byStart
    const byCreated = right.createdAt.localeCompare(left.createdAt)
    if (byCreated !== 0) return byCreated
    return left.id.localeCompare(right.id)
  })
}

type StatementColumnId =
  | "entryDate"
  | "loanLabel"
  | "kind"
  | "bankAccountName"
  | "principalAmount"
  | "interestAmount"
  | "amount"
  | "outstandingAfter"

const statementColumns: readonly ListColumn<StatementColumnId>[] = [
  { id: "entryDate", label: "Date", align: "left", locked: true },
  { id: "loanLabel", label: "Loan", align: "left", locked: false },
  { id: "kind", label: "Type", align: "left", locked: true },
  { id: "bankAccountName", label: "Bank Account", align: "left", locked: false },
  { id: "principalAmount", label: "Principal", align: "right", locked: false },
  { id: "interestAmount", label: "Interest", align: "right", locked: false },
  { id: "amount", label: "Bank Amount", align: "right", locked: false },
  {
    id: "outstandingAfter",
    label: "Outstanding",
    align: "right",
    locked: true,
  },
]

const defaultStatementSort: SortState<StatementColumnId> = {
  key: "entryDate",
  direction: "asc",
}

export function LenderDetailView({
  lender,
  loans,
  statement,
  lenders,
  bankAccounts,
  paymentMethods,
  error,
}: {
  lender: LenderRow | null
  loans: LoanRow[]
  statement: LenderStatementLine[]
  lenders: LenderOption[]
  bankAccounts: BankAccountChoice[]
  paymentMethods: string[]
  error: string | null
}) {
  const seesMoney = useSeesMoney()
  const canAdd = useCan("loans", "add")
  const canEdit = useCan("loans", "edit")

  const [loanSort, setLoanSort] = useState<SortState<LenderLoanColumnId>>(
    defaultLenderLoanSort,
  )
  const [statementSort, setStatementSort] = useState<
    SortState<StatementColumnId>
  >(defaultStatementSort)

  const [editLenderOpen, setEditLenderOpen] = useState(false)
  const [editLenderSession, setEditLenderSession] = useState(0)

  const [addLoanOpen, setAddLoanOpen] = useState(false)
  const [addLoanSession, setAddLoanSession] = useState(0)

  const loanById = useMemo(
    () => new Map(loans.map((item) => [item.id, item])),
    [loans],
  )

  const sortedLoans = useMemo(
    () => sortLenderLoans(loans, loanSort),
    [loans, loanSort],
  )

  const sortedStatement = useMemo(() => {
    const dir = statementSort.direction === "asc" ? 1 : -1
    const indexed = statement.map((line, index) => ({ line, index }))
    return indexed
      .sort((a, b) => {
        const left = a.line
        const right = b.line
        let primary = 0
        switch (statementSort.key) {
          case "entryDate":
            primary =
              left.entryDate.localeCompare(right.entryDate) || a.index - b.index
            break
          case "loanLabel":
            primary = compareText(
              resolveLoanLabel(left, loanById),
              resolveLoanLabel(right, loanById),
            )
            break
          case "kind":
            primary = compareText(
              loanEntryKindLabel(left.kind),
              loanEntryKindLabel(right.kind),
            )
            break
          case "bankAccountName":
            primary = compareText(left.bankAccountName, right.bankAccountName)
            break
          case "principalAmount":
            primary = left.principalAmount - right.principalAmount
            break
          case "interestAmount":
            primary = left.interestAmount - right.interestAmount
            break
          case "amount":
            primary = left.amount - right.amount
            break
          case "outstandingAfter":
            primary = left.outstandingAfter - right.outstandingAfter
            break
        }
        if (primary !== 0) return primary * dir
        return a.index - b.index
      })
      .map((item) => item.line)
  }, [statement, statementSort, loanById])

  if (!lender) {
    return (
      <div className="flex flex-col gap-3.5">
        <PageHeader
          title="Lender"
          breadcrumbs={[
            { label: "Loans", href: "/accounts/loans" },
            { label: "Lenders", href: "/accounts/loans/lenders" },
            { label: "Not Found" },
          ]}
        />
        <Card>
          <CardContent className="flex flex-col gap-3 py-6">
            <p role="alert" className="text-sm text-destructive">
              {error ?? "That lender could not be found."}
            </p>
            <Button
              variant="outline"
              className="w-fit pointer-coarse:h-11"
              nativeButton={false}
              render={<Link href="/accounts/loans/lenders" prefetch={false} />}
            >
              Back to Lenders
            </Button>
          </CardContent>
        </Card>
      </div>
    )
  }

  const currentLender = lender
  const contactLine = [currentLender.contactPerson, currentLender.phone]
    .filter(Boolean)
    .join(" · ")

  function openEditLender() {
    setEditLenderSession((s) => s + 1)
    setEditLenderOpen(true)
  }

  function openAddLoan() {
    setAddLoanSession((s) => s + 1)
    setAddLoanOpen(true)
  }

  return (
    <div className="flex flex-col gap-3.5">
      <PageHeader
        title={currentLender.name}
        breadcrumbs={[
          { label: "Loans", href: "/accounts/loans" },
          { label: "Lenders", href: "/accounts/loans/lenders" },
          { label: currentLender.name },
        ]}
        description={
          <span className="inline-flex flex-wrap items-center gap-2">
            <Badge variant="outline">
              {loanTypeLabel(currentLender.lenderType)}
            </Badge>
            <StatusBadge status={lenderStatusValue(currentLender.isActive)} />
            {contactLine ? <span>{contactLine}</span> : null}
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
                onClick={openEditLender}
              >
                <Pencil aria-hidden="true" data-icon="inline-start" />
                Edit Lender
              </Button>
            ) : null}
            {canAdd && currentLender.isActive ? (
              <Button
                type="button"
                className="pointer-coarse:h-11"
                onClick={openAddLoan}
              >
                <Plus aria-hidden="true" data-icon="inline-start" />
                Add Loan
              </Button>
            ) : null}
          </>
        }
      />

      {currentLender.notes ? (
        <p className="px-1 whitespace-pre-wrap text-label text-muted-foreground md:px-0">
          {currentLender.notes}
        </p>
      ) : null}

      <div className="grid grid-cols-2 gap-2.5 md:grid-cols-2 md:gap-4 xl:grid-cols-4">
        <Card size="sm">
          <CardContent className="flex min-w-0 flex-col gap-1">
            <p className="truncate text-label text-muted-foreground">
              Total Borrowed
            </p>
            <p
              className="min-w-0 truncate text-metric tabular-nums"
              title={seesMoney ? formatMoney(currentLender.borrowed) : undefined}
            >
              <Money value={currentLender.borrowed} />
            </p>
            <p className="truncate text-caption text-muted-foreground">
              {currentLender.loanCount}{" "}
              {currentLender.loanCount === 1 ? "loan" : "loans"} ·{" "}
              {currentLender.activeLoanCount} active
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
              title={
                seesMoney
                  ? formatMoney(currentLender.principalRepaid)
                  : undefined
              }
            >
              <Money value={currentLender.principalRepaid} />
            </p>
            <p className="truncate text-caption text-muted-foreground">
              Liability reduction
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
              title={
                seesMoney ? formatMoney(currentLender.interestPaid) : undefined
              }
            >
              <Money value={currentLender.interestPaid} />
            </p>
            <p className="truncate text-caption text-muted-foreground">
              Finance Cost in P&amp;L
            </p>
          </CardContent>
        </Card>

        <Card size="sm">
          <CardContent className="flex min-w-0 flex-col gap-1">
            <p className="truncate text-label text-muted-foreground">
              Still Owed
            </p>
            <p
              className="min-w-0 truncate text-metric tabular-nums"
              title={
                seesMoney ? formatMoney(currentLender.outstanding) : undefined
              }
            >
              <Money value={currentLender.outstanding} />
            </p>
            <p className="truncate text-caption text-muted-foreground">
              Loans Payable
            </p>
          </CardContent>
        </Card>
      </div>

      <Tabs defaultValue="loans" className="min-w-0">
        <TabsList>
          <TabsTrigger value="loans">Loans ({loans.length})</TabsTrigger>
          <TabsTrigger value="statement">
            Statement ({statement.length})
          </TabsTrigger>
        </TabsList>

        <TabsContent value="loans" className="flex flex-col gap-3">
          <DataList
            columns={lenderLoanColumns}
            rows={sortedLoans}
            rowKey={(item) => item.id}
            sort={loanSort}
            onSort={(key) => setLoanSort(toggleSort(loanSort, key))}
            visibility={{}}
            error={null}
            hidePagination
            emptyMessage="No Loans For This Lender Yet."
            emptyState={{
              kind: "none",
              action:
                canAdd && currentLender.isActive ? (
                  <Button
                    type="button"
                    className="pointer-coarse:h-11"
                    onClick={openAddLoan}
                  >
                    <Plus aria-hidden="true" data-icon="inline-start" />
                    Add Loan
                  </Button>
                ) : undefined,
            }}
            rangeText={rangeLabel(
              sortedLoans.length === 0 ? 0 : 1,
              sortedLoans.length,
              sortedLoans.length,
              "loan",
              "loans",
            )}
            mobileItem={(item) => ({
              title: (
                <Link href={`/accounts/loans/${item.id}`} prefetch={false}>
                  {item.reference || `Loan · ${formatIsoDate(item.startDate)}`}
                </Link>
              ),
              value: <StatusBadge status={item.status} />,
              subtitle: [
                formatIsoDate(item.startDate),
                seesMoney ? `Principal ${formatMoney(item.principal)}` : null,
              ]
                .filter(Boolean)
                .join(" · "),
              meta: <Money value={item.outstanding} className="tabular-nums" />,
            })}
            renderCell={(item, columnId) => (
              <LenderLoanCell loan={item} columnId={columnId} />
            )}
          />
        </TabsContent>

        <TabsContent value="statement" className="flex flex-col gap-3">
          <DataList
            columns={statementColumns}
            rows={sortedStatement}
            rowKey={(item) => item.entryId}
            sort={statementSort}
            onSort={(key) => setStatementSort(toggleSort(statementSort, key))}
            visibility={{}}
            error={null}
            hidePagination
            emptyMessage="No Disbursements Or Repayments Yet."
            emptyState={{ kind: "none" }}
            rangeText={rangeLabel(
              sortedStatement.length === 0 ? 0 : 1,
              sortedStatement.length,
              sortedStatement.length,
              "entry",
              "entries",
            )}
            mobileItem={(item) => {
              const label = resolveLoanLabel(item, loanById)
              return {
                title: (
                  <Link
                    href={`/accounts/loans/${item.loanId}`}
                    prefetch={false}
                  >
                    {loanEntryKindLabel(item.kind)} · {label}
                  </Link>
                ),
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
                ]
                  .filter(Boolean)
                  .join(" · "),
                meta: (
                  <Money
                    value={item.outstandingAfter}
                    className="tabular-nums"
                  />
                ),
                detail:
                  item.kind === "repayment" &&
                  item.interestAmount > 0 &&
                  seesMoney
                    ? `Principal ${formatMoney(item.principalAmount)} · Interest ${formatMoney(item.interestAmount)}`
                    : item.notes || undefined,
              }
            }}
            renderCell={(item, columnId) => (
              <StatementCell
                item={item}
                columnId={columnId}
                loanLabel={resolveLoanLabel(item, loanById)}
              />
            )}
          />
        </TabsContent>
      </Tabs>

      <LenderFormDialog
        key={`edit-lender-${editLenderSession}`}
        open={editLenderOpen}
        onOpenChange={setEditLenderOpen}
        lender={currentLender}
      />

      <LoanFormDialog
        key={`add-loan-${addLoanSession}`}
        open={addLoanOpen}
        onOpenChange={setAddLoanOpen}
        loan={null}
        lenders={lenders}
        defaultLenderId={currentLender.id}
        bankAccounts={bankAccounts}
        paymentMethods={paymentMethods}
      />
    </div>
  )
}

function resolveLoanLabel(
  line: LenderStatementLine,
  loanById: ReadonlyMap<string, LoanRow>,
): string {
  if (line.loanLabel) return line.loanLabel
  const loan = loanById.get(line.loanId)
  if (loan?.startDate) {
    return `Loan · ${formatIsoDate(loan.startDate)}`
  }
  return "Loan"
}

function LenderLoanCell({
  loan,
  columnId,
}: {
  loan: LoanRow
  columnId: LenderLoanColumnId
}) {
  switch (columnId) {
    case "startDate":
      return (
        <Link
          href={`/accounts/loans/${loan.id}`}
          prefetch={false}
          className="font-semibold underline-offset-4 hover:underline"
        >
          {formatIsoDate(loan.startDate)}
        </Link>
      )
    case "reference":
      return loan.reference ? (
        <Link
          href={`/accounts/loans/${loan.id}`}
          prefetch={false}
          className="min-w-0 truncate underline-offset-4 hover:underline"
          title={loan.reference}
        >
          {loan.reference}
        </Link>
      ) : (
        <span className="text-muted-foreground">—</span>
      )
    case "principal":
      return <Money value={loan.principal} />
    case "disbursed":
      return <Money value={loan.disbursed} />
    case "principalRepaid":
      return <Money value={loan.principalRepaid} />
    case "outstanding":
      return <Money value={loan.outstanding} className="font-semibold" />
    case "status":
      return <StatusBadge status={loan.status} />
  }
}

function StatementCell({
  item,
  columnId,
  loanLabel,
}: {
  item: LenderStatementLine
  columnId: StatementColumnId
  loanLabel: string
}) {
  switch (columnId) {
    case "entryDate":
      return <span>{formatIsoDate(item.entryDate)}</span>
    case "loanLabel":
      return (
        <Link
          href={`/accounts/loans/${item.loanId}`}
          prefetch={false}
          className="min-w-0 truncate font-medium underline-offset-4 hover:underline"
          title={loanLabel}
        >
          {loanLabel}
        </Link>
      )
    case "kind":
      return (
        <Badge variant={item.kind === "disbursement" ? "success" : "outline"}>
          {loanEntryKindLabel(item.kind)}
        </Badge>
      )
    case "bankAccountName":
      return <span>{item.bankAccountName || "—"}</span>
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
    case "outstandingAfter":
      return (
        <Money
          value={item.outstandingAfter}
          className="font-semibold tabular-nums"
        />
      )
  }
}
