"use client"

import { ListSearch } from "@/components/list-search"
import { useCan } from "@/components/access-provider"

import { MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react"
import Link from "next/link"
import { useMemo, useState, useTransition, type ReactNode } from "react"

import { exportOperationalExpensesGrid } from "@/app/(app)/accounts/export-actions"
import { deleteOperationalExpense } from "@/app/(app)/accounts/expenses/actions"
import { ExpenseFormDialog } from "@/app/(app)/accounts/expenses/expense-form-dialog"
import { CustomizeColumns, DataList } from "@/components/data-list"
import { ListExport } from "@/components/list-export"
import { DeleteConfirmDialog } from "@/components/delete-confirm-dialog"
import { Money } from "@/components/money"
import { PageHeader, SectionHeader } from "@/components/page-header"
import { RecordLink } from "@/components/record-link"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import type { BankAccountChoice } from "@/lib/bank-account"
import { createColumnStore } from "@/lib/column-visibility-store"
import { formatIsoDate } from "@/lib/format"
import { formatRecordedAt } from "@/lib/recorded-at"
import {
  rangeLabel,
  toggleSort,
  type SortState,
} from "@/lib/list-paging"
import {
  defaultExpenseColumns,
  defaultExpenseSort,
  expenseColumns,
  sanitizeExpenseColumns,
  sortExpenses,
  type ExpenseColumnId,
  type ExpenseColumnVisibility,
  type NamedOption,
  type OperationalExpenseRow,
} from "@/lib/operational-expenses"
import {
  LIST_PAGE_SIZE,
  pageSizeQueryValue,
  SERVER_PAGE_SIZES,
  sortQueryParams,
} from "@/lib/page-query"
import { useColumnVisibility } from "@/lib/use-column-visibility"
import { useUrlSearch } from "@/lib/use-url-search"
import type { OfficeCategoryGroup } from "@/lib/report-cost-group"
import { cn } from "@/lib/utils"

const locked = new Set<ExpenseColumnId>([
  "expenseDate",
  "category",
  "name",
  "amount",
  "project",
  "department",
])

const expenseColumnStore = createColumnStore<ExpenseColumnVisibility>(
  "dsa-erp.operational-expenses.columns.v2",
  defaultExpenseColumns(),
  sanitizeExpenseColumns,
)

export function ExpensesTable({
  expenses,
  poExpenses = [],
  categories,
  projects,
  departments,
  paymentMethods,
  bankAccounts,
  total,
  page,
  pageSize = LIST_PAGE_SIZE,
  error,
  initialQuery = "",
  sort = defaultExpenseSort,
  pager,
}: {
  expenses: OperationalExpenseRow[]
  poExpenses?: OperationalExpenseRow[]
  categories: OfficeCategoryGroup[]
  projects: NamedOption[]
  departments: NamedOption[]
  paymentMethods: string[]
  bankAccounts: BankAccountChoice[]
  total: number
  page: number
  pageSize?: number
  pageCount?: number
  error: string | null
  initialQuery?: string
  sort?: SortState<ExpenseColumnId>
  pager?: ReactNode
}) {
  const canAdd = useCan("expenses", "add")
  const canEdit = useCan("expenses", "edit")
  const canDelete = useCan("expenses", "delete")

  const visibility = useColumnVisibility(expenseColumnStore)
  const { query, setQuery, setParams } = useUrlSearch(initialQuery, undefined, {
    options: SERVER_PAGE_SIZES,
    fallback: LIST_PAGE_SIZE,
  })
  const [formOpen, setFormOpen] = useState(false)
  const [formExpense, setFormExpense] = useState<OperationalExpenseRow | null>(
    null,
  )
  const [formSession, setFormSession] = useState(0)
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<OperationalExpenseRow | null>(
    null,
  )
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [deleting, startDelete] = useTransition()

  const sortedPo = useMemo(
    () => sortExpenses(poExpenses, sort),
    [poExpenses, sort],
  )

  const effectiveTotal = error ? 0 : total
  const rangeStart =
    effectiveTotal === 0 || expenses.length === 0
      ? 0
      : (page - 1) * pageSize + 1
  const rangeEnd =
    effectiveTotal === 0 || expenses.length === 0
      ? 0
      : Math.min(effectiveTotal, rangeStart + expenses.length - 1)

  function openForm(expense: OperationalExpenseRow | null) {
    setFormExpense(expense)
    setFormSession((current) => current + 1)
    setFormOpen(true)
  }

  function confirmDelete() {
    if (!pendingDelete) {
      return
    }

    const id = pendingDelete.id
    startDelete(async () => {
      try {
        const result = await deleteOperationalExpense(id)
        if (result.error) {
          setDeleteError(result.error)
          return
        }

        setDeleteOpen(false)
        setDeleteError(null)
      } catch {
        setDeleteError("Could not delete this expense.")
      }
    })
  }

  function changeVisibility(id: ExpenseColumnId, checked: boolean) {
    if (locked.has(id)) {
      return
    }

    expenseColumnStore.write({ ...visibility, [id]: checked })
  }

  return (
    <div className="flex flex-col gap-3.5">
      <PageHeader
        title="Operational Expenses"
        className="mb-0 md:mb-2"
        actions={
          <>
            <ListExport
              loadGrid={() =>
                exportOperationalExpensesGrid({
                  q: query,
                  sortKey: sort.key,
                  sortDir: sort.direction,
                })
              }
            />
            <CustomizeColumns
              columns={expenseColumns}
              visibility={visibility}
              onVisibilityChange={changeVisibility}
            />
            {canAdd ? (
              <Button type="button" onClick={() => openForm(null)}>
                <Plus aria-hidden="true" data-icon="inline-start" />
                Add Expense
              </Button>
            ) : null}
          </>
        }
      />
      <ListSearch
        query={query}
        onQueryChange={setQuery}
        placeholder="Search expenses"
      />
      <DataList
        columns={expenseColumns}
        rows={error ? [] : expenses}
        rowKey={(expense) => expense.id}
        sort={sort}
        onSort={(key) => {
          const next = toggleSort(sort, key)
          setParams(sortQueryParams(next, defaultExpenseSort))
        }}
        visibility={visibility}
        error={error}
        emptyMessage={
          query.trim()
            ? "No Matching Operational Expenses."
            : "No Operational Expenses Yet."
        }
        emptyState={
          !query.trim()
            ? {
                kind: "none",
                action: canAdd ? (
                  <Button type="button" onClick={() => openForm(null)}>
                    <Plus aria-hidden="true" data-icon="inline-start" />
                    Add Expense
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
          "expense",
          "expenses",
        )}
        totalCount={effectiveTotal}
        pageSize={{
          value: pageSize,
          options: SERVER_PAGE_SIZES,
          onChange: (n) =>
            setParams({ size: pageSizeQueryValue(n, LIST_PAGE_SIZE) }),
        }}
        hidePagination
        mobileItem={(expense) => ({
          title: expense.name || expense.category || "—",
          subtitle: [
            expense.expenseDate ? formatIsoDate(expense.expenseDate) : "",
            expense.name ? expense.category : "",
            expense.projectName || "Office",
            expense.departmentName,
            expense.vendorName,
            expense.bankAccountName,
            expense.voucherNo,
          ]
            .filter(Boolean)
            .join(" · "),
          meta: <Money value={expense.amount} />,
        })}
        renderCell={(expense, columnId) => (
          <Cell expense={expense} columnId={columnId} />
        )}
        renderActions={(expense) => (
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Actions for ${expense.name || expense.category || "expense"}`}
                />
              }
            >
              <MoreHorizontal aria-hidden="true" className="size-4" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuItem
                nativeButton={false}
                render={<Link href={`/documents/vouchers/new?expense=${expense.id}`} prefetch={false} />}
              >
                Print / Download
              </DropdownMenuItem>
              {canEdit ? (
                <DropdownMenuItem onClick={() => openForm(expense)}>
                  <Pencil aria-hidden="true" />
                  Edit
                </DropdownMenuItem>
              ) : null}
              {canEdit && canDelete ? <DropdownMenuSeparator /> : null}
              {canDelete ? (
                <DropdownMenuItem
                  variant="destructive"
                  onClick={() => {
                    setDeleteError(null)
                    setPendingDelete(expense)
                    setDeleteOpen(true)
                  }}
                >
                  <Trash2 aria-hidden="true" />
                  Delete
                </DropdownMenuItem>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      />
      {pager}
      {!error && sortedPo.length > 0 ? (
        <div className="mt-2 flex flex-col gap-3">
          <SectionHeader title="Operational Purchase Order Payments" />
          <DataList
            columns={expenseColumns}
            rows={sortedPo}
            rowKey={(expense) => expense.id}
            sort={sort}
            onSort={(key) => {
              const next = toggleSort(sort, key)
              setParams(sortQueryParams(next, defaultExpenseSort))
            }}
            visibility={visibility}
            error={null}
            emptyMessage="No Operational Purchase Order Payments."
            rangeText={rangeLabel(
              1,
              sortedPo.length,
              sortedPo.length,
              "PO payment",
              "PO payments",
            )}
            hidePagination
            mobileItem={(expense) => ({
              title: expense.name || expense.category || "—",
              subtitle: [
                expense.expenseDate ? formatIsoDate(expense.expenseDate) : "",
                expense.name ? expense.category : "",
                expense.projectName || "Office",
                expense.departmentName,
                "From Operational PO",
                expense.vendorName,
                expense.bankAccountName,
                expense.voucherNo,
              ]
                .filter(Boolean)
                .join(" · "),
              meta: <Money value={expense.amount} />,
            })}
            renderCell={(expense, columnId) => (
              <Cell expense={expense} columnId={columnId} />
            )}
            renderActions={(expense) => (
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Actions for ${expense.name || expense.category || "PO payment"}`}
                    />
                  }
                >
                  <MoreHorizontal aria-hidden="true" className="size-4" />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-52">
                  <DropdownMenuItem
                    nativeButton={false}
                    render={<Link href={`/purchase-orders/${expense.purchaseOrderId}`} prefetch={false} />}
                  >
                    View Purchase Order
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          />
        </div>
      ) : null}
      <ExpenseFormDialog
        key={formSession}
        open={formOpen}
        onOpenChange={setFormOpen}
        expense={formExpense}
        categories={categories}
        projects={projects}
        departments={departments}
        paymentMethods={paymentMethods}
        bankAccounts={bankAccounts}
      />
      <DeleteConfirmDialog
        open={deleteOpen}
        onOpenChange={(nextOpen) => {
          if (nextOpen || deleting) {
            return
          }

          setDeleteOpen(false)
          setDeleteError(null)
        }}
        title="Delete Operational Expense"
        itemName={pendingDelete?.name || pendingDelete?.vendorName || pendingDelete?.category}
        error={deleteError}
        pending={deleting}
        confirmKey={pendingDelete?.id}
        onConfirm={confirmDelete}
      />
    </div>
  )
}

function Cell({
  expense,
  columnId,
}: {
  expense: OperationalExpenseRow
  columnId: ExpenseColumnId
}) {
  switch (columnId) {
    case "expenseDate":
      return expense.expenseDate ? (
        <span className="text-muted-foreground">{formatIsoDate(expense.expenseDate)}</span>
      ) : (
        <span className="text-muted-foreground">—</span>
      )
    case "category":
      return (
        <span className="flex min-w-0 flex-col">
          <span
            className={cn(
              "text-ui font-semibold",
              !expense.category && "text-muted-foreground",
            )}
          >
            {expense.category || "—"}
          </span>
          <span className="text-label text-muted-foreground">
            {expense.createdByName} · {formatRecordedAt(expense.createdAt)}
          </span>
          {expense.fromPurchaseOrder ? (
            <RecordLink
              href={`/purchase-orders/${expense.purchaseOrderId}`}
              className="text-label text-muted-foreground underline underline-offset-4"
            >
              From Operational PO
            </RecordLink>
          ) : null}
          {expense.vendorName ? (
            <span className="text-label text-muted-foreground">
              Vendor {expense.vendorName}
            </span>
          ) : null}
        </span>
      )
    case "name":
      return expense.name ? (
        <span className="text-ui block max-w-64 truncate font-medium" title={expense.name}>
          {expense.name}
        </span>
      ) : (
        <span className="text-muted-foreground">—</span>
      )
    case "amount":
      return <Money value={expense.amount} />
    case "paymentMethod":
      return expense.paymentMethod ? (
        <span>{expense.paymentMethod}</span>
      ) : (
        <span className="text-muted-foreground">—</span>
      )
    case "project":
      return expense.projectName ? (
        <span>{expense.projectName}</span>
      ) : (
        <span className="text-muted-foreground">Office</span>
      )
    case "department":
      return expense.departmentName ? (
        <span>{expense.departmentName}</span>
      ) : (
        <span className="text-muted-foreground">—</span>
      )
    case "bankingChannel":
      return expense.bankAccountName ? (
        <span>{expense.bankAccountName}</span>
      ) : (
        <span className="text-muted-foreground">—</span>
      )
    case "voucherNo":
      return expense.voucherNo ? (
        <span>{expense.voucherNo}</span>
      ) : (
        <span className="text-muted-foreground">—</span>
      )
    case "notes":
      return expense.notes ? (
        <span className="block max-w-64 truncate" title={expense.notes}>
          {expense.notes}
        </span>
      ) : (
        <span className="text-muted-foreground">—</span>
      )
    case "recordedBy":
      return expense.createdByName ? (
        <span>{expense.createdByName}</span>
      ) : (
        <span className="text-muted-foreground">—</span>
      )
  }
}
