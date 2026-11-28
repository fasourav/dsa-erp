"use client"

import { MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react"
import Link from "next/link"
import { useState, useTransition } from "react"

import {
  deleteLender,
  setLenderActive,
} from "@/app/(app)/accounts/loans/lenders/actions"
import { LenderFormDialog } from "@/app/(app)/accounts/loans/lenders/lender-form-dialog"
import { useCan, useSeesMoney } from "@/components/access-provider"
import { DataList } from "@/components/data-list"
import { DeleteConfirmDialog } from "@/components/delete-confirm-dialog"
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
import { formatMoney } from "@/lib/format"
import {
  rangeLabel,
  toggleSort,
  type SortState,
} from "@/lib/list-paging"
import {
  defaultLenderSort,
  lenderColumns,
  lenderStatusValue,
  loanTypeLabel,
  type LenderColumnId,
  type LenderRow,
} from "@/lib/loans"
import type { LendersListTotals } from "@/lib/loans-data"
import { sortQueryParams } from "@/lib/page-query"
import { savedToast } from "@/lib/saved"
import { useUrlSearch } from "@/lib/use-url-search"

export function LendersView({
  lenders,
  totals,
  error,
  initialQuery = "",
  sort = defaultLenderSort,
}: {
  lenders: LenderRow[]
  totals: LendersListTotals
  error: string | null
  initialQuery?: string
  sort?: SortState<LenderColumnId>
}) {
  const seesMoney = useSeesMoney()
  const canAdd = useCan("loans", "add")
  const canEdit = useCan("loans", "edit")
  const canDelete = useCan("loans", "delete")

  const { query, setQuery, setParams } = useUrlSearch(initialQuery)

  const [dialogOpen, setDialogOpen] = useState(false)
  const [editingLender, setEditingLender] = useState<LenderRow | null>(null)
  const [dialogSession, setDialogSession] = useState(0)

  const [statusError, setStatusError] = useState<string | null>(null)
  const [togglingStatus, startStatusTransition] = useTransition()

  const [deleteOpen, setDeleteOpen] = useState(false)
  const [pendingDelete, setPendingDelete] = useState<LenderRow | null>(null)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [deleting, startDelete] = useTransition()

  const effectiveTotal = error ? 0 : lenders.length
  const rangeStart = effectiveTotal === 0 ? 0 : 1
  const rangeEnd = effectiveTotal

  function openLenderForm(lender: LenderRow | null) {
    setEditingLender(lender)
    setDialogSession((s) => s + 1)
    setDialogOpen(true)
  }

  function handleToggleActive(lender: LenderRow) {
    setStatusError(null)
    startStatusTransition(async () => {
      try {
        const result = await setLenderActive(
          lender.id,
          !lender.isActive,
          lender.updatedAt,
        )
        if (result.error) {
          setStatusError(result.error)
          return
        }
        savedToast()
      } catch {
        setStatusError("Could not update lender status.")
      }
    })
  }

  function confirmDelete() {
    if (!pendingDelete) return
    const id = pendingDelete.id
    startDelete(async () => {
      try {
        const result = await deleteLender(id)
        if (result.error) {
          setDeleteError(result.error)
          return
        }
        setDeleteOpen(false)
        setDeleteError(null)
      } catch {
        setDeleteError("Could not delete this lender.")
      }
    })
  }

  return (
    <div className="flex flex-col gap-3.5">
      <PageHeader
        title="Lenders"
        description="Who You Borrow From"
        breadcrumbs={[
          { label: "Loans", href: "/accounts/loans" },
          { label: "Lenders" },
        ]}
        className="mb-0 md:mb-2"
        actions={
          canAdd ? (
            <Button
              type="button"
              className="pointer-coarse:h-11"
              onClick={() => openLenderForm(null)}
            >
              <Plus aria-hidden="true" data-icon="inline-start" />
              Add Lender
            </Button>
          ) : undefined
        }
      />

      {statusError ? (
        <p role="alert" className="px-1 text-sm text-destructive md:px-0">
          {statusError}
        </p>
      ) : null}

      <div className="grid grid-cols-2 gap-2.5 md:grid-cols-2 md:gap-4 xl:grid-cols-4">
        <Card size="sm">
          <CardContent className="flex min-w-0 flex-col gap-1">
            <p className="truncate text-label text-muted-foreground">
              Active Lenders
            </p>
            <p
              className="min-w-0 truncate text-metric tabular-nums"
              title={`${totals.activeLenders} active, ${totals.inactiveLenders} inactive`}
            >
              {totals.activeLenders}
            </p>
            <p className="truncate text-caption text-muted-foreground">
              {totals.inactiveLenders} Inactive
            </p>
          </CardContent>
        </Card>

        <Card size="sm">
          <CardContent className="flex min-w-0 flex-col gap-1">
            <p className="truncate text-label text-muted-foreground">
              Total Borrowed
            </p>
            <p
              className="min-w-0 truncate text-metric tabular-nums"
              title={seesMoney ? formatMoney(totals.borrowed) : undefined}
            >
              <Money value={totals.borrowed} />
            </p>
            <p className="truncate text-caption text-muted-foreground">
              Principal received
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
              title={seesMoney ? formatMoney(totals.principalRepaid) : undefined}
            >
              <Money value={totals.principalRepaid} />
            </p>
            <p className="truncate text-caption text-muted-foreground">
              Liability reduction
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
              title={seesMoney ? formatMoney(totals.outstanding) : undefined}
            >
              <Money value={totals.outstanding} />
            </p>
            <p className="truncate text-caption text-muted-foreground">
              Interest paid: <Money value={totals.interestPaid} />
            </p>
          </CardContent>
        </Card>
      </div>

      <ListSearch
        query={query}
        onQueryChange={setQuery}
        placeholder="Search lender, contact, phone, or type"
      />

      <DataList
        columns={lenderColumns}
        rows={error ? [] : lenders}
        rowKey={(lender) => lender.id}
        sort={sort}
        onSort={(key) => {
          const next = toggleSort(sort, key)
          setParams(sortQueryParams(next, defaultLenderSort))
        }}
        visibility={{}}
        error={error}
        emptyMessage={query.trim() ? "No Matching Lenders." : "No Lenders Yet."}
        emptyState={
          !query.trim()
            ? {
                kind: "none",
                action: canAdd ? (
                  <Button
                    type="button"
                    className="pointer-coarse:h-11"
                    onClick={() => openLenderForm(null)}
                  >
                    <Plus aria-hidden="true" data-icon="inline-start" />
                    Add Lender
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
          "lender",
          "lenders",
        )}
        totalCount={effectiveTotal}
        hidePagination
        mobileItem={(lender) => ({
          title: (
            <Link
              href={`/accounts/loans/lenders/${lender.id}`}
              prefetch={false}
            >
              {lender.name}
            </Link>
          ),
          value: <StatusBadge status={lenderStatusValue(lender.isActive)} />,
          subtitle: `${loanTypeLabel(lender.lenderType)} · ${lender.loanCount} ${lender.loanCount === 1 ? "loan" : "loans"}`,
          meta: <Money value={lender.outstanding} className="tabular-nums" />,
        })}
        renderCell={(lender, columnId) => (
          <LenderCell lender={lender} columnId={columnId} />
        )}
        renderActions={(lender) => (
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="pointer-coarse:size-11"
                  aria-label={`Actions for ${lender.name}`}
                />
              }
            >
              <MoreHorizontal aria-hidden="true" className="size-4" />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuItem
                nativeButton={false}
                render={
                  <Link
                    href={`/accounts/loans/lenders/${lender.id}`}
                    prefetch={false}
                  />
                }
              >
                Open Statement
              </DropdownMenuItem>
              {canEdit ? (
                <DropdownMenuItem onClick={() => openLenderForm(lender)}>
                  <Pencil aria-hidden="true" />
                  Edit Lender
                </DropdownMenuItem>
              ) : null}
              {canEdit ? (
                <DropdownMenuItem
                  disabled={togglingStatus}
                  onClick={() => handleToggleActive(lender)}
                >
                  {lender.isActive ? "Set Inactive" : "Set Active"}
                </DropdownMenuItem>
              ) : null}
              {canDelete && lender.loanCount === 0 ? (
                <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    variant="destructive"
                    onClick={() => {
                      setDeleteError(null)
                      setPendingDelete(lender)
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

      <LenderFormDialog
        key={`lender-${dialogSession}`}
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        lender={editingLender}
      />

      <DeleteConfirmDialog
        open={deleteOpen}
        onOpenChange={(nextOpen) => {
          if (nextOpen || deleting) return
          setDeleteOpen(false)
          setDeleteError(null)
        }}
        title="Delete Lender"
        itemName={pendingDelete?.name}
        error={deleteError}
        pending={deleting}
        confirmKey={pendingDelete?.id}
        onConfirm={confirmDelete}
      />
    </div>
  )
}

function LenderCell({
  lender,
  columnId,
}: {
  lender: LenderRow
  columnId: LenderColumnId
}) {
  const contactLine = [lender.contactPerson, lender.phone]
    .filter(Boolean)
    .join(" · ")

  switch (columnId) {
    case "name":
      return (
        <div className="flex min-w-0 flex-col">
          <Link
            href={`/accounts/loans/lenders/${lender.id}`}
            prefetch={false}
            className="min-w-0 truncate text-ui font-semibold underline-offset-4 hover:underline"
            title={lender.name}
          >
            {lender.name}
          </Link>
          {contactLine ? (
            <span
              className="min-w-0 truncate text-caption text-muted-foreground"
              title={contactLine}
            >
              {contactLine}
            </span>
          ) : null}
        </div>
      )
    case "lenderType":
      return <Badge variant="outline">{loanTypeLabel(lender.lenderType)}</Badge>
    case "loanCount":
      return <span className="tabular-nums">{lender.loanCount}</span>
    case "borrowed":
      return <Money value={lender.borrowed} />
    case "principalRepaid":
      return <Money value={lender.principalRepaid} />
    case "interestPaid":
      return <Money value={lender.interestPaid} />
    case "outstanding":
      return <Money value={lender.outstanding} className="font-semibold" />
    case "status":
      return <StatusBadge status={lenderStatusValue(lender.isActive)} />
  }
}
