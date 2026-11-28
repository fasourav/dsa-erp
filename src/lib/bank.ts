import { compareText } from "@/lib/format"
import {
  sanitizeColumnVisibility,
  type ListColumn,
  type SortState,
} from "@/lib/list-paging"
import { moneyCents } from "@/lib/payment-status"

export const bankDirections = ["inflow", "outflow"] as const
export type BankDirection = (typeof bankDirections)[number]

export const bankSourceKinds = [
  "project_income",
  "vendor_expense",
  "operational_expense",
  "vat_tax",
  "other",
  "payroll",
  "transfer",
  "deposit",
  "withdrawal",
  "loan_received",
  "loan_repayment",
] as const
export type BankSourceKind = (typeof bankSourceKinds)[number]

export function isBankDirection(value: string): value is BankDirection {
  return bankDirections.includes(value as BankDirection)
}

export function isBankSourceKind(value: string): value is BankSourceKind {
  return bankSourceKinds.includes(value as BankSourceKind)
}

export function bankDirectionLabel(direction: BankDirection): string {
  return direction === "inflow" ? "Inflow" : "Outflow"
}

export function bankSourceLabel(
  source: BankSourceKind,
  options?: { projectId?: string | null },
): string {
  switch (source) {
    case "project_income":
      return "Project Income"
    case "vendor_expense":
      return options && !options.projectId
        ? "Operational Expense (PO)"
        : "Vendor Expense"
    case "operational_expense":
      return "Operational Expense"
    case "vat_tax":
      return "VAT / Tax"
    case "other":
      return "Other"
    case "payroll":
      return "Monthly Salary"
    case "transfer":
      return "Transfer"
    case "deposit":
      return "Deposit"
    case "withdrawal":
      return "Withdrawal"
    case "loan_received":
      return "Loan Received"
    case "loan_repayment":
      return "Loan Repayment"
  }
}

export function bankFlowLabel(direction: BankDirection): string {
  return direction === "inflow" ? "Incoming" : "Outgoing"
}

export type BankAccountRow = {
  id: string
  name: string
  accountHolderName: string
  accountNumber: string
  bankName: string
  routingNumber: string
  address: string
  openingBalance: number
  currency: string
  isActive: boolean
  sortOrder: number
}

export type BankTransactionRow = {
  id: string
  bankAccountId: string
  accountName: string
  transactionDate: string
  createdAt: string
  direction: BankDirection
  amount: number
  sourceKind: BankSourceKind
  paymentMethod: string
  projectId: string
  projectName: string
  notes: string
  balance: number
  linked: boolean
  transferId: string
  loanEntryId: string
  loanId: string
}

export type AccountFilter = {
  id: string
  name: string
}

export type BankAccountColumnId = "name" | "bankName" | "currency" | "isActive"
export type BankAccountOptionalColumnId = Exclude<BankAccountColumnId, "name">
export type BankAccountColumnVisibility = Record<
  BankAccountOptionalColumnId,
  boolean
>

export const bankAccountColumns: readonly ListColumn<BankAccountColumnId>[] = [
  { id: "name", label: "Account", align: "left", locked: true },
  { id: "bankName", label: "Bank", align: "left", locked: false },
  { id: "currency", label: "Currency", align: "left", locked: false },
  { id: "isActive", label: "Status", align: "left", locked: false },
]

const accountVisibility: BankAccountColumnVisibility = {
  bankName: true,
  currency: true,
  isActive: true,
}

export function defaultBankAccountColumns(): BankAccountColumnVisibility {
  return { ...accountVisibility }
}

export function sanitizeBankAccountColumns(
  value: unknown,
): BankAccountColumnVisibility {
  return sanitizeColumnVisibility(
    ["bankName", "currency", "isActive"],
    defaultBankAccountColumns(),
    value,
  )
}

export type BankTransactionColumnId =
  | "transactionDate"
  | "accountName"
  | "direction"
  | "sourceKind"
  | "amount"
  | "balance"

export type BankTransactionOptionalColumnId = Exclude<
  BankTransactionColumnId,
  "transactionDate" | "accountName"
>

export type BankTransactionColumnVisibility = Record<
  BankTransactionOptionalColumnId,
  boolean
>

export const sortableBankTransactionColumns = [
  "transactionDate",
  "direction",
  "sourceKind",
  "amount",
] as const

export const defaultBankTransactionSort: SortState<BankTransactionColumnId> = {
  key: "transactionDate",
  direction: "desc",
}

export const bankTransactionColumns: readonly ListColumn<BankTransactionColumnId>[] =
  [
    { id: "transactionDate", label: "Date", align: "left", locked: true },
    { id: "accountName", label: "Account", align: "left", locked: true, sortable: false },
    { id: "direction", label: "Direction", align: "left", locked: false },
    {
      id: "sourceKind",
      label: "Source",
      align: "left",
      locked: false,
      sortText: { asc: "By source type", desc: "By source type, reversed" },
    },
    { id: "amount", label: "Amount", align: "right", locked: false },
    { id: "balance", label: "Balance", align: "right", locked: false, sortable: false },
  ]

const transactionVisibility: BankTransactionColumnVisibility = {
  direction: true,
  sourceKind: true,
  amount: true,
  balance: true,
}

export function defaultBankTransactionColumns(): BankTransactionColumnVisibility {
  return { ...transactionVisibility }
}

export function sanitizeBankTransactionColumns(
  value: unknown,
): BankTransactionColumnVisibility {
  return sanitizeColumnVisibility(
    ["direction", "sourceKind", "amount", "balance"],
    defaultBankTransactionColumns(),
    value,
  )
}

export function sortBankAccounts(
  rows: readonly BankAccountRow[],
  sort: SortState<BankAccountColumnId>,
): BankAccountRow[] {
  const direction = sort.direction === "asc" ? 1 : -1
  return [...rows].sort((left, right) => {
    const primary = compareAccounts(left, right, sort.key) * direction
    return primary === 0 ? left.id.localeCompare(right.id) : primary
  })
}

function compareAccounts(
  left: BankAccountRow,
  right: BankAccountRow,
  key: BankAccountColumnId,
): number {
  switch (key) {
    case "name":
    case "bankName":
    case "currency":
      return compareText(left[key], right[key])
    case "isActive":
      return Number(left.isActive) - Number(right.isActive)
  }
}

export function sortBankTransactions(
  rows: readonly BankTransactionRow[],
  sort: SortState<BankTransactionColumnId>,
): BankTransactionRow[] {
  const direction = sort.direction === "asc" ? 1 : -1
  return [...rows].sort((left, right) => {
    const primary = compareTransactions(left, right, sort.key) * direction
    if (primary !== 0) {
      return primary
    }

    if (sort.key === "transactionDate") {
      return compareLedgerOrder(left, right) * direction
    }

    return compareLedgerOrder(left, right)
  })
}

export function compareLedgerOrder(
  left: { transactionDate: string; createdAt: string; id: string },
  right: { transactionDate: string; createdAt: string; id: string },
): number {
  return (
    left.transactionDate.localeCompare(right.transactionDate) ||
    left.createdAt.localeCompare(right.createdAt) ||
    left.id.localeCompare(right.id)
  )
}

function compareTransactions(
  left: BankTransactionRow,
  right: BankTransactionRow,
  key: BankTransactionColumnId,
): number {
  switch (key) {
    case "transactionDate":
      return left.transactionDate.localeCompare(right.transactionDate)
    case "accountName":
    case "direction":
    case "sourceKind":
      return compareText(left[key], right[key])
    case "amount":
    case "balance":
      return left[key] - right[key]
  }
}

export function withRunningBalances(
  rows: readonly Omit<BankTransactionRow, "balance">[],
  openingByAccount: ReadonlyMap<string, number>,
): BankTransactionRow[] {
  const groups = new Map<string, Omit<BankTransactionRow, "balance">[]>()

  for (const row of rows) {
    const key = row.bankAccountId || row.id
    const group = groups.get(key) ?? []
    group.push(row)
    groups.set(key, group)
  }

  const balanceById = new Map<string, number>()

  for (const group of groups.values()) {
    const ordered = [...group].sort(compareLedgerOrder)

    const accountId = ordered[0]?.bankAccountId ?? ""
    let cents = moneyCents(openingByAccount.get(accountId) ?? 0)
    for (const row of ordered) {
      const signed =
        row.direction === "inflow"
          ? moneyCents(row.amount)
          : -moneyCents(row.amount)
      cents += signed
      balanceById.set(row.id, cents / 100)
    }
  }

  return rows.map((row) => ({
    ...row,
    balance: balanceById.get(row.id) ?? 0,
  }))
}
