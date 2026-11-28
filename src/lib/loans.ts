import { compareText } from "@/lib/format"
import {
  sanitizeColumnVisibility,
  type ListColumn,
  type SortState,
} from "@/lib/list-paging"
import { moneyCents } from "@/lib/payment-status"
import { isIsoDate, MAX_AMOUNT } from "@/lib/project-validation"

export const loanTypes = ["bank", "personal", "director"] as const
export type LoanType = (typeof loanTypes)[number]

export const loanStatuses = ["active", "closed"] as const
export type LoanStatus = (typeof loanStatuses)[number]

export const loanEntryKinds = ["disbursement", "repayment"] as const
export type LoanEntryKind = (typeof loanEntryKinds)[number]

export function isLoanType(value: string): value is LoanType {
  return loanTypes.includes(value as LoanType)
}

export function isLoanStatus(value: string): value is LoanStatus {
  return loanStatuses.includes(value as LoanStatus)
}

export function isLoanEntryKind(value: string): value is LoanEntryKind {
  return loanEntryKinds.includes(value as LoanEntryKind)
}

export function loanTypeLabel(type: LoanType): string {
  switch (type) {
    case "bank":
      return "Bank Loan"
    case "personal":
      return "Personal Loan"
    case "director":
      return "Director Loan"
  }
}

export function loanEntryKindLabel(kind: LoanEntryKind): string {
  return kind === "disbursement" ? "Received" : "Repayment"
}

export type LoanRow = {
  id: string
  lenderId: string
  lenderName: string
  loanType: LoanType
  reference: string
  principal: number
  startDate: string
  interestRate: number | null
  termMonths: number | null
  status: LoanStatus
  notes: string
  createdAt: string
  updatedAt: string
  createdByName: string
  disbursed: number
  principalRepaid: number
  interestPaid: number
  outstanding: number
  lastRepaymentOn: string
  entryCount: number
  earliestEntryDate: string
}

export type LenderRow = {
  id: string
  name: string
  lenderType: LoanType
  contactPerson: string
  phone: string
  notes: string
  isActive: boolean
  createdAt: string
  updatedAt: string
  createdByName: string
  loanCount: number
  activeLoanCount: number
  borrowed: number
  principalRepaid: number
  interestPaid: number
  outstanding: number
}

export type LenderSeed = Omit<
  LenderRow,
  | "loanCount"
  | "activeLoanCount"
  | "borrowed"
  | "principalRepaid"
  | "interestPaid"
  | "outstanding"
>

export type LenderOption = {
  id: string
  name: string
  lenderType: LoanType
  isActive: boolean
}

export type LenderStatementLine = {
  entryId: string
  loanId: string
  loanLabel: string
  entryDate: string
  kind: LoanEntryKind
  bankAccountName: string
  principalAmount: number
  interestAmount: number
  amount: number
  notes: string
  outstandingAfter: number
}

export type ActiveLoanOption = {
  id: string
  lenderName: string
  loanType: LoanType
  reference: string
  principal: number
  disbursed: number
  principalRepaid: number
  outstanding: number
  startDate: string
  interestRate: number | null
  termMonths: number | null
}

export type LoanEntryRow = {
  id: string
  loanId: string
  kind: LoanEntryKind
  entryDate: string
  bankAccountId: string
  bankAccountName: string
  principalAmount: number
  interestAmount: number
  amount: number
  paymentMethod: string
  notes: string
  createdAt: string
  updatedAt: string
  createdByName: string
}

export type LoansListKpis = {
  outstanding: number
  activeCount: number
  closedCount: number
  fiscalYear: number
  principalRepaidYtd: number
  interestPaidYtd: number
}

export type LoansSummaryTile = {
  outstanding: number
  activeCount: number
}

export type LoanColumnId =
  | "lenderName"
  | "loanType"
  | "startDate"
  | "principal"
  | "principalRepaid"
  | "outstanding"
  | "lastRepaymentOn"
  | "status"

export type LoanOptionalColumnId = Exclude<
  LoanColumnId,
  "lenderName" | "outstanding"
>

export type LoanColumnVisibility = Record<LoanOptionalColumnId, boolean>

export const sortableLoanColumns = [
  "lenderName",
  "loanType",
  "startDate",
  "principal",
  "principalRepaid",
  "outstanding",
  "lastRepaymentOn",
  "status",
] as const

export const defaultLoanSort: SortState<LoanColumnId> = {
  key: "startDate",
  direction: "desc",
}

export const loanColumns: readonly ListColumn<LoanColumnId>[] = [
  { id: "lenderName", label: "Lender", align: "left", locked: true },
  { id: "loanType", label: "Type", align: "left", locked: false },
  { id: "startDate", label: "Start Date", align: "left", locked: false },
  { id: "principal", label: "Principal", align: "right", locked: false },
  { id: "principalRepaid", label: "Repaid", align: "right", locked: false },
  { id: "outstanding", label: "Outstanding", align: "right", locked: true },
  { id: "lastRepaymentOn", label: "Last Repayment", align: "left", locked: false },
  { id: "status", label: "Status", align: "left", locked: false },
]

const defaultVisibility: LoanColumnVisibility = {
  loanType: true,
  startDate: true,
  principal: true,
  principalRepaid: true,
  lastRepaymentOn: true,
  status: true,
}

export function defaultLoanColumns(): LoanColumnVisibility {
  return { ...defaultVisibility }
}

export function sanitizeLoanColumns(value: unknown): LoanColumnVisibility {
  return sanitizeColumnVisibility(
    [
      "loanType",
      "startDate",
      "principal",
      "principalRepaid",
      "lastRepaymentOn",
      "status",
    ],
    defaultLoanColumns(),
    value,
  )
}

export type LoanEntryColumnId =
  | "entryDate"
  | "kind"
  | "bankAccountName"
  | "principalAmount"
  | "interestAmount"
  | "amount"
  | "notes"

export const loanEntryColumns: readonly ListColumn<LoanEntryColumnId>[] = [
  { id: "entryDate", label: "Date", align: "left", locked: true },
  { id: "kind", label: "Type", align: "left", locked: true },
  { id: "bankAccountName", label: "Bank Account", align: "left", locked: false },
  { id: "principalAmount", label: "Principal", align: "right", locked: false },
  { id: "interestAmount", label: "Interest", align: "right", locked: false },
  { id: "amount", label: "Bank Amount", align: "right", locked: true },
  { id: "notes", label: "Notes", align: "left", locked: false, sortable: false },
]

export const defaultLoanEntrySort: SortState<LoanEntryColumnId> = {
  key: "entryDate",
  direction: "desc",
}

export function sortLoans(
  rows: readonly LoanRow[],
  sort: SortState<LoanColumnId>,
): LoanRow[] {
  const dir = sort.direction === "asc" ? 1 : -1
  return [...rows].sort((left, right) => {
    const primary = compareLoans(left, right, sort.key) * dir
    if (primary !== 0) return primary
    const byStart = right.startDate.localeCompare(left.startDate)
    if (byStart !== 0) return byStart
    const byCreated = right.createdAt.localeCompare(left.createdAt)
    if (byCreated !== 0) return byCreated
    return left.id.localeCompare(right.id)
  })
}

function compareLoans(left: LoanRow, right: LoanRow, key: LoanColumnId): number {
  switch (key) {
    case "lenderName":
      return compareText(left.lenderName, right.lenderName)
    case "loanType":
      return compareText(loanTypeLabel(left.loanType), loanTypeLabel(right.loanType))
    case "startDate":
      return left.startDate.localeCompare(right.startDate)
    case "lastRepaymentOn":
      return (left.lastRepaymentOn || "").localeCompare(right.lastRepaymentOn || "")
    case "principal":
      return left.principal - right.principal
    case "principalRepaid":
      return left.principalRepaid - right.principalRepaid
    case "outstanding":
      return left.outstanding - right.outstanding
    case "status":
      return compareText(left.status, right.status)
  }
}

export function sortLoanEntries(
  rows: readonly LoanEntryRow[],
  sort: SortState<LoanEntryColumnId>,
): LoanEntryRow[] {
  const dir = sort.direction === "asc" ? 1 : -1
  return [...rows].sort((left, right) => {
    const primary = compareLoanEntries(left, right, sort.key) * dir
    if (primary !== 0) return primary
    const byDate = right.entryDate.localeCompare(left.entryDate)
    if (byDate !== 0) return byDate
    const byCreated = right.createdAt.localeCompare(left.createdAt)
    if (byCreated !== 0) return byCreated
    return right.id.localeCompare(left.id)
  })
}

function compareLoanEntries(
  left: LoanEntryRow,
  right: LoanEntryRow,
  key: LoanEntryColumnId,
): number {
  switch (key) {
    case "entryDate":
      return left.entryDate.localeCompare(right.entryDate)
    case "kind":
      return compareText(loanEntryKindLabel(left.kind), loanEntryKindLabel(right.kind))
    case "bankAccountName":
      return compareText(left.bankAccountName, right.bankAccountName)
    case "principalAmount":
      return left.principalAmount - right.principalAmount
    case "interestAmount":
      return left.interestAmount - right.interestAmount
    case "amount":
      return left.amount - right.amount
    case "notes":
      return compareText(left.notes, right.notes)
  }
}

export function loanSearchText(row: LoanRow): string {
  return [
    row.lenderName,
    row.reference,
    loanTypeLabel(row.loanType),
    row.loanType,
    row.startDate,
    row.lastRepaymentOn,
    row.status,
    row.notes,
    String(row.principal),
    String(row.principalRepaid),
    String(row.outstanding),
  ]
    .filter(Boolean)
    .join(" ")
}

export function normalizeLenderName(value: string): string {
  return value.trim().replace(/\s+/g, " ")
}

export function lenderNameKey(value: string): string {
  return normalizeLenderName(value).toLowerCase()
}

export type LenderNameRow = {
  id: string
  name: string | null
  is_active: boolean | null
}

/** Finds an existing lender with the same normalized name. Pass excludeId when editing. */
export function findLenderNameMatch(
  rows: readonly LenderNameRow[],
  name: string,
  excludeId?: string,
): { id: string; isActive: boolean } | null {
  const key = lenderNameKey(name)
  if (!key) return null
  const row = rows.find(
    (item) => item.id !== excludeId && lenderNameKey(item.name ?? "") === key,
  )
  return row ? { id: row.id, isActive: row.is_active !== false } : null
}

export const LENDER_EXISTS_PICK_MESSAGE =
  "That lender already exists. Choose it from the list."
export const LENDER_EXISTS_INACTIVE_MESSAGE =
  "That lender exists but is Inactive. Reactivate it in Lenders."
export const LENDER_NAME_TAKEN_MESSAGE = "A lender with this name already exists."
export const LENDER_NAME_TAKEN_INACTIVE_MESSAGE =
  "A lender with this name already exists but is Inactive. Set it to Active instead of adding a new one."

export function lenderStatusValue(isActive: boolean): "active" | "inactive" {
  return isActive ? "active" : "inactive"
}

export type LenderColumnId =
  | "name"
  | "lenderType"
  | "loanCount"
  | "borrowed"
  | "principalRepaid"
  | "interestPaid"
  | "outstanding"
  | "status"

export const sortableLenderColumns = [
  "name",
  "lenderType",
  "loanCount",
  "borrowed",
  "principalRepaid",
  "interestPaid",
  "outstanding",
  "status",
] as const

export const defaultLenderSort: SortState<LenderColumnId> = {
  key: "name",
  direction: "asc",
}

export const lenderColumns: readonly ListColumn<LenderColumnId>[] = [
  { id: "name", label: "Lender", align: "left", locked: true },
  { id: "lenderType", label: "Type", align: "left", locked: false },
  { id: "loanCount", label: "Loans", align: "right", locked: false },
  { id: "borrowed", label: "Borrowed", align: "right", locked: false },
  { id: "principalRepaid", label: "Repaid", align: "right", locked: false },
  { id: "interestPaid", label: "Interest Paid", align: "right", locked: false },
  { id: "outstanding", label: "Still Owed", align: "right", locked: true },
  { id: "status", label: "Status", align: "left", locked: false },
]

export function sortLenders(
  rows: readonly LenderRow[],
  sort: SortState<LenderColumnId>,
): LenderRow[] {
  const dir = sort.direction === "asc" ? 1 : -1
  return [...rows].sort((left, right) => {
    const primary = compareLenders(left, right, sort.key) * dir
    if (primary !== 0) return primary
    const byName = compareText(left.name, right.name)
    if (byName !== 0) return byName
    return left.id.localeCompare(right.id)
  })
}

function compareLenders(
  left: LenderRow,
  right: LenderRow,
  key: LenderColumnId,
): number {
  switch (key) {
    case "name":
      return compareText(left.name, right.name)
    case "lenderType":
      return compareText(
        loanTypeLabel(left.lenderType),
        loanTypeLabel(right.lenderType),
      )
    case "loanCount":
      return left.loanCount - right.loanCount
    case "borrowed":
      return left.borrowed - right.borrowed
    case "principalRepaid":
      return left.principalRepaid - right.principalRepaid
    case "interestPaid":
      return left.interestPaid - right.interestPaid
    case "outstanding":
      return left.outstanding - right.outstanding
    case "status":
      return compareText(
        lenderStatusValue(left.isActive),
        lenderStatusValue(right.isActive),
      )
  }
}

export function lenderSearchText(row: LenderRow): string {
  return [
    row.name,
    row.contactPerson,
    row.phone,
    loanTypeLabel(row.lenderType),
    row.lenderType,
    lenderStatusValue(row.isActive),
    row.notes,
  ]
    .filter(Boolean)
    .join(" ")
}

export function summarizeLenders(
  lenders: readonly LenderSeed[],
  loans: readonly Pick<
    LoanRow,
    | "lenderId"
    | "status"
    | "disbursed"
    | "principalRepaid"
    | "interestPaid"
    | "outstanding"
  >[],
): LenderRow[] {
  const byLender = new Map<
    string,
    {
      loanCount: number
      activeLoanCount: number
      borrowed: number
      principalRepaid: number
      interestPaid: number
      outstanding: number
    }
  >()

  for (const loan of loans) {
    const agg = byLender.get(loan.lenderId) ?? {
      loanCount: 0,
      activeLoanCount: 0,
      borrowed: 0,
      principalRepaid: 0,
      interestPaid: 0,
      outstanding: 0,
    }
    agg.loanCount += 1
    if (loan.status === "active") {
      agg.activeLoanCount += 1
    }
    agg.borrowed += loan.disbursed
    agg.principalRepaid += loan.principalRepaid
    agg.interestPaid += loan.interestPaid
    agg.outstanding += loan.outstanding
    byLender.set(loan.lenderId, agg)
  }

  return lenders.map((lender) => {
    const agg = byLender.get(lender.id)
    return {
      id: lender.id,
      name: lender.name,
      lenderType: lender.lenderType,
      contactPerson: lender.contactPerson,
      phone: lender.phone,
      notes: lender.notes,
      isActive: lender.isActive,
      createdAt: lender.createdAt,
      updatedAt: lender.updatedAt,
      createdByName: lender.createdByName,
      loanCount: agg?.loanCount ?? 0,
      activeLoanCount: agg?.activeLoanCount ?? 0,
      borrowed: roundMoney(agg?.borrowed ?? 0),
      principalRepaid: roundMoney(agg?.principalRepaid ?? 0),
      interestPaid: roundMoney(agg?.interestPaid ?? 0),
      outstanding: roundMoney(agg?.outstanding ?? 0),
    }
  })
}

function isEntryMap(
  value:
    | ReadonlyMap<string, readonly LoanEntryRow[]>
    | Record<string, readonly LoanEntryRow[]>,
): value is ReadonlyMap<string, readonly LoanEntryRow[]> {
  return value instanceof Map
}

export function buildLenderStatement(
  loans: readonly Pick<LoanRow, "id" | "reference">[],
  entriesByLoan:
    | ReadonlyMap<string, readonly LoanEntryRow[]>
    | Record<string, readonly LoanEntryRow[]>,
): LenderStatementLine[] {
  const collected: Array<{ entry: LoanEntryRow; loanLabel: string }> = []
  for (const loan of loans) {
    const entries = isEntryMap(entriesByLoan)
      ? (entriesByLoan.get(loan.id) ?? [])
      : (entriesByLoan[loan.id] ?? [])
    const loanLabel = loan.reference.trim()
    for (const entry of entries) {
      collected.push({ entry, loanLabel })
    }
  }

  collected.sort((left, right) => {
    const byDate = left.entry.entryDate.localeCompare(right.entry.entryDate)
    if (byDate !== 0) return byDate
    const leftKind = left.entry.kind === "disbursement" ? 0 : 1
    const rightKind = right.entry.kind === "disbursement" ? 0 : 1
    if (leftKind !== rightKind) return leftKind - rightKind
    const byCreated = left.entry.createdAt.localeCompare(right.entry.createdAt)
    if (byCreated !== 0) return byCreated
    return left.entry.id.localeCompare(right.entry.id)
  })

  let running = 0
  return collected.map(({ entry, loanLabel }) => {
    if (entry.kind === "disbursement") {
      running = roundMoney(running + entry.principalAmount)
    } else {
      running = roundMoney(running - entry.principalAmount)
    }
    return {
      entryId: entry.id,
      loanId: entry.loanId,
      loanLabel,
      entryDate: entry.entryDate,
      kind: entry.kind,
      bankAccountName: entry.bankAccountName,
      principalAmount: entry.principalAmount,
      interestAmount: entry.interestAmount,
      amount: entry.amount,
      notes: entry.notes,
      outstandingAfter: running,
    }
  })
}

export const ENTRY_BEFORE_START_MESSAGE =
  "This date can't be earlier than the loan's start date."

export const START_AFTER_ENTRY_MESSAGE =
  "The start date can't be later than an existing disbursement or repayment."

export const REPAYMENT_BEFORE_FUNDS_MESSAGE =
  "A repayment can't be dated before the loan money it repays was received."

export type DatedLoanPrincipal = {
  kind: string
  entryDate: string
  principal: number
}

/**
 * Returns the first entry date on which principal repaid up to and including
 * that date exceeds principal received up to and including that date, or on
 * which a repayment (even interest-only) is dated before any loan money was
 * received, or null. Same-day receipts and repayments count together. Mirrors
 * the M4 DB guard.
 */
export function firstUnfundedRepaymentDate(
  entries: readonly DatedLoanPrincipal[],
): string | null {
  const byDay = new Map<
    string,
    { received: number; repaid: number; hasRepayment: boolean }
  >()
  for (const entry of entries) {
    if (entry.kind !== "disbursement" && entry.kind !== "repayment") continue
    const day = entry.entryDate.slice(0, 10)
    if (!isIsoDate(day)) continue
    const cents = moneyCents(entry.principal)
    const bucket = byDay.get(day) ?? {
      received: 0,
      repaid: 0,
      hasRepayment: false,
    }
    if (entry.kind === "disbursement") {
      bucket.received += cents
    } else {
      bucket.repaid += cents
      bucket.hasRepayment = true
    }
    byDay.set(day, bucket)
  }

  const days = [...byDay.keys()].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
  let receivedToDate = 0
  let repaidToDate = 0
  for (const day of days) {
    const bucket = byDay.get(day)!
    receivedToDate += bucket.received
    repaidToDate += bucket.repaid
    if (
      repaidToDate > receivedToDate ||
      (bucket.hasRepayment && receivedToDate === 0)
    ) {
      return day
    }
  }
  return null
}

/** Pure ISO YYYY-MM-DD comparison (never converts through Date/timezones). */
export function isIsoBefore(dateIso: string, referenceIso: string): boolean {
  if (!isIsoDate(dateIso) || !isIsoDate(referenceIso)) return false
  return dateIso < referenceIso
}

export function earliestIsoDate(dates: readonly string[]): string {
  let earliest = ""
  for (const item of dates) {
    if (!isIsoDate(item)) continue
    if (!earliest || item < earliest) {
      earliest = item
    }
  }
  return earliest
}

export function capStartDateMax(todayIso: string, earliestEntryDate: string): string {
  if (isIsoDate(earliestEntryDate) && earliestEntryDate < todayIso) {
    return earliestEntryDate
  }
  return todayIso
}

function daysInCalendarMonth(year: number, month1Based: number): number {
  if (month1Based === 2) {
    const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
    return leap ? 29 : 28
  }
  if (
    month1Based === 4 ||
    month1Based === 6 ||
    month1Based === 9 ||
    month1Based === 11
  ) {
    return 30
  }
  return 31
}

/** Adds whole calendar months to an ISO YYYY-MM-DD string with zero UTC/local Date shifting. */
export function addMonthsIso(isoDate: string, monthsToAdd: number): string {
  if (!isIsoDate(isoDate)) return ""
  const [y, m, d] = isoDate.split("-").map(Number)
  const totalMonths = y * 12 + (m - 1) + monthsToAdd
  const nextYear = Math.floor(totalMonths / 12)
  const nextMonth = (totalMonths % 12) + 1
  const clampedDay = Math.min(d, daysInCalendarMonth(nextYear, nextMonth))
  return `${String(nextYear).padStart(4, "0")}-${String(nextMonth).padStart(2, "0")}-${String(clampedDay).padStart(2, "0")}`
}

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100
}

export function parseInterestRate(raw: string): {
  value: number | null
  error: string | null
} {
  const trimmed = raw.trim()
  if (!trimmed) return { value: null, error: null }
  const parsed = Number(trimmed)
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 100) {
    return { value: null, error: "Enter a rate between 0 and 100%." }
  }
  return { value: Math.round(parsed * 1000) / 1000, error: null }
}

export function parseTermMonths(raw: string): {
  value: number | null
  error: string | null
} {
  const trimmed = raw.trim()
  if (!trimmed) return { value: null, error: null }
  if (!/^\d+$/.test(trimmed)) {
    return { value: null, error: "Enter whole months between 1 and 600." }
  }
  const parsed = Number(trimmed)
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 600) {
    return { value: null, error: "Enter whole months between 1 and 600." }
  }
  return { value: parsed, error: null }
}

export function parseNonNegativeAmount(
  raw: string,
  label: string,
): { value: number | null; error: string | null } {
  const trimmed = raw.trim().replace(/,/g, "")
  if (!trimmed) return { value: 0, error: null }
  const parsed = Number(trimmed)
  if (!Number.isFinite(parsed)) return { value: null, error: `Enter a valid ${label}.` }
  if (parsed < 0) return { value: null, error: `The ${label} can't be negative.` }
  if (parsed > MAX_AMOUNT) {
    return { value: null, error: `The ${label} can't be more than ৳99,99,99,999.99.` }
  }
  return { value: roundMoney(parsed), error: null }
}

export type ScheduleInstallment = {
  installment: number
  dueDate: string
  openingBalance: number
  payment: number
  principal: number
  interest: number
  closingBalance: number
  status: "paid" | "due" | "upcoming"
}

export type LoanScheduleSummary = {
  monthlyEmi: number
  totalPrincipal: number
  totalInterest: number
  totalPayable: number
  rows: ScheduleInstallment[]
}

function rawMonthlyEmi(principal: number, annualRate: number, termMonths: number): number {
  if (termMonths <= 0 || principal <= 0) return 0
  const monthlyRate = annualRate / 100 / 12
  if (monthlyRate <= 0) {
    return roundMoney(principal / termMonths)
  }
  const factor = Math.pow(1 + monthlyRate, termMonths)
  return roundMoney((principal * monthlyRate * factor) / (factor - 1))
}

/** Client-only reducing-balance EMI schedule estimate (never stored in the DB). */
export function computeLoanSchedule(input: {
  principal: number
  interestRate: number | null
  termMonths: number | null
  startDate: string
  principalRepaid: number
  todayIso: string
}): LoanScheduleSummary | null {
  const { principal, interestRate, termMonths, startDate, principalRepaid, todayIso } = input
  if (
    interestRate === null ||
    termMonths === null ||
    termMonths < 1 ||
    principal <= 0 ||
    !isIsoDate(startDate)
  ) {
    return null
  }

  const monthlyRate = interestRate / 100 / 12
  const monthlyEmi = rawMonthlyEmi(principal, interestRate, termMonths)
  const repaidCents = moneyCents(principalRepaid)

  let opening = roundMoney(principal)
  let cumulativePrincipal = 0
  let totalInterest = 0
  const rows: ScheduleInstallment[] = []

  for (let i = 1; i <= termMonths; i += 1) {
    const dueDate = addMonthsIso(startDate, i)
    const interest = monthlyRate > 0 ? roundMoney(opening * monthlyRate) : 0
    let principalPart: number
    if (i === termMonths) {
      principalPart = opening
    } else if (monthlyRate <= 0) {
      principalPart = Math.min(opening, monthlyEmi)
    } else {
      principalPart = Math.min(opening, Math.max(0, roundMoney(monthlyEmi - interest)))
    }
    const payment = roundMoney(principalPart + interest)
    const closing = roundMoney(Math.max(0, opening - principalPart))
    cumulativePrincipal = roundMoney(cumulativePrincipal + principalPart)
    totalInterest = roundMoney(totalInterest + interest)

    const isPaid = repaidCents >= moneyCents(cumulativePrincipal)
    const status: ScheduleInstallment["status"] = isPaid
      ? "paid"
      : dueDate <= todayIso
        ? "due"
        : "upcoming"

    rows.push({
      installment: i,
      dueDate,
      openingBalance: opening,
      payment,
      principal: principalPart,
      interest,
      closingBalance: closing,
      status,
    })

    opening = closing
  }

  return {
    monthlyEmi,
    totalPrincipal: roundMoney(principal),
    totalInterest,
    totalPayable: roundMoney(principal + totalInterest),
    rows,
  }
}

export function estimatedEmiSplit(loan: {
  principal: number
  outstanding: number
  interestRate: number | null
  termMonths: number | null
}): { principal: number; interest: number } | null {
  if (
    loan.interestRate === null ||
    loan.termMonths === null ||
    loan.termMonths < 1 ||
    loan.principal <= 0 ||
    loan.outstanding <= 0
  ) {
    return null
  }

  const monthlyRate = loan.interestRate / 100 / 12
  const emi = rawMonthlyEmi(loan.principal, loan.interestRate, loan.termMonths)
  const interest = monthlyRate > 0 ? roundMoney(loan.outstanding * monthlyRate) : 0
  const principal =
    monthlyRate <= 0
      ? Math.min(loan.outstanding, emi)
      : Math.min(loan.outstanding, Math.max(0, roundMoney(emi - interest)))

  return {
    principal: roundMoney(principal),
    interest: roundMoney(interest),
  }
}
