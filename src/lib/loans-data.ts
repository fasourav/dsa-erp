import { filterRows } from "@/lib/list-filter"
import type { BankAccountChoice } from "@/lib/bank-account"
import { fetchAllPages } from "@/lib/fetch-pages"
import { toNumber } from "@/lib/format"
import { isUuid } from "@/lib/ids"
import { paginateRows, type SortState } from "@/lib/list-paging"
import {
  defaultLoanSort,
  earliestIsoDate,
  isLoanEntryKind,
  isLoanStatus,
  isLoanType,
  loanSearchText,
  roundMoney,
  sortLoanEntries,
  sortLoans,
  defaultLoanEntrySort,
  type ActiveLoanOption,
  type LoanColumnId,
  type LoanEntryRow,
  type LoanRow,
  type LoansListKpis,
  type LoansSummaryTile,
} from "@/lib/loans"
import { LIST_PAGE_SIZE } from "@/lib/page-query"
import { businessTodayIsoDate, dateInputValue } from "@/lib/project-validation"
import { createClient } from "@/lib/supabase/server"
import { mergeCategorySuggestions } from "@/lib/vendor-summary"

function emptyKpis(fiscalYear: number): LoansListKpis {
  return {
    outstanding: 0,
    activeCount: 0,
    closedCount: 0,
    fiscalYear,
    principalRepaidYtd: 0,
    interestPaidYtd: 0,
  }
}

/**
 * Dashboard compact metric summary. Soft-fails to `null` when there are zero
 * loans, when RLS hides loans, or when the database query errors.
 */
export async function getDashboardLoansSummary(): Promise<LoansSummaryTile | null> {
  try {
    const supabase = await createClient()
    const [loansResult, balancesResult] = await Promise.all([
      supabase.from("loans").select("id, status"),
      supabase.from("loan_balances").select("loan_id, outstanding"),
    ])

    if (loansResult.error || balancesResult.error) return null
    const loans = loansResult.data ?? []
    if (loans.length === 0) return null

    const activeCount = loans.filter((row) => row.status === "active").length
    const outstanding = roundMoney(
      (balancesResult.data ?? []).reduce(
        (sum, row) => sum + toNumber(row.outstanding),
        0,
      ),
    )

    return { outstanding, activeCount }
  } catch {
    return null
  }
}

async function loadLoansDataset() {
  const supabase = await createClient()
  const [loanRows, balanceRows, entryRows, bankAccountRows, methodRows, profileRows] =
    await Promise.all([
      fetchAllPages(
        (from, to) =>
          supabase
            .from("loans")
            .select(
              "id, lender_name, loan_type, reference, principal, start_date, interest_rate, term_months, status, notes, created_at, updated_at, created_by",
            )
            .order("start_date", { ascending: false })
            .order("created_at", { ascending: false })
            .order("id", { ascending: false })
            .range(from, to),
        "Loan list is larger than expected.",
      ),
      fetchAllPages(
        (from, to) =>
          supabase
            .from("loan_balances")
            .select(
              "loan_id, disbursed, principal_repaid, interest_paid, outstanding, last_repayment_on",
            )
            .order("loan_id", { ascending: true })
            .range(from, to),
        "Loan balances list is larger than expected.",
      ),
      fetchAllPages(
        (from, to) =>
          supabase
            .from("loan_entries")
            .select(
              "id, loan_id, kind, entry_date, bank_account_id, principal_amount, interest_amount, amount, payment_method, notes, created_at, updated_at, created_by",
            )
            .order("entry_date", { ascending: false })
            .order("created_at", { ascending: false })
            .order("id", { ascending: false })
            .range(from, to),
        "Loan entries list is larger than expected.",
      ),
      fetchAllPages(
        (from, to) =>
          supabase
            .from("bank_accounts_readable")
            .select("id, name, bank_name, is_active, sort_order")
            .order("sort_order", { ascending: true })
            .order("created_at", { ascending: true })
            .order("id", { ascending: true })
            .range(from, to),
        "Bank account list is larger than expected.",
      ),
      fetchAllPages(
        (from, to) =>
          supabase
            .from("payment_methods")
            .select("name, sort_order")
            .order("sort_order", { ascending: true })
            .order("name", { ascending: true })
            .range(from, to),
        "Payment method list is larger than expected.",
      ),
      supabase.from("profiles").select("id, display_name, email"),
    ])

  const profileNames = new Map<string, string>()
  for (const row of profileRows.data ?? []) {
    if (row.id) {
      profileNames.set(
        row.id,
        row.display_name?.trim() || row.email?.trim() || "User",
      )
    }
  }

  const bankAccounts: BankAccountChoice[] = bankAccountRows.flatMap((row) => {
    if (!row.id) return []
    return [
      {
        id: row.id,
        name: row.name?.trim() ?? "",
        bankName: row.bank_name?.trim() ?? "",
        isActive: row.is_active ?? true,
      },
    ]
  })
  const bankNamesById = new Map(bankAccounts.map((acc) => [acc.id, acc.name]))

  const balancesByLoanId = new Map(
    balanceRows.flatMap((row) =>
      row.loan_id ? [[row.loan_id, row] as const] : [],
    ),
  )

  const entryDatesByLoan = new Map<string, string[]>()
  const entryCountByLoan = new Map<string, number>()
  const entriesByLoan = new Map<string, LoanEntryRow[]>()

  const today = businessTodayIsoDate()
  const fiscalYear = Number(today.slice(0, 4))
  const fyStart = `${String(fiscalYear).padStart(4, "0")}-01-01`
  let principalRepaidYtd = 0
  let interestPaidYtd = 0

  for (const row of entryRows) {
    if (!row.id || !row.loan_id || !isLoanEntryKind(row.kind)) continue
    const entryDate = dateInputValue(row.entry_date ?? "")
    const dates = entryDatesByLoan.get(row.loan_id) ?? []
    if (entryDate) dates.push(entryDate)
    entryDatesByLoan.set(row.loan_id, dates)
    entryCountByLoan.set(row.loan_id, (entryCountByLoan.get(row.loan_id) ?? 0) + 1)

    const principalAmount = toNumber(row.principal_amount)
    const interestAmount = toNumber(row.interest_amount)
    if (row.kind === "repayment" && entryDate >= fyStart && entryDate <= today) {
      principalRepaidYtd = roundMoney(principalRepaidYtd + principalAmount)
      interestPaidYtd = roundMoney(interestPaidYtd + interestAmount)
    }

    const mappedEntry: LoanEntryRow = {
      id: row.id,
      loanId: row.loan_id,
      kind: row.kind,
      entryDate,
      bankAccountId: row.bank_account_id,
      bankAccountName: bankNamesById.get(row.bank_account_id) ?? "",
      principalAmount,
      interestAmount,
      amount: toNumber(row.amount),
      paymentMethod: row.payment_method?.trim() ?? "",
      notes: row.notes ?? "",
      createdAt: row.created_at ?? "",
      updatedAt: row.updated_at ?? "",
      createdByName: row.created_by
        ? profileNames.get(row.created_by) ?? "User"
        : "User",
    }
    const list = entriesByLoan.get(row.loan_id) ?? []
    list.push(mappedEntry)
    entriesByLoan.set(row.loan_id, list)
  }

  const loans: LoanRow[] = loanRows.flatMap((row) => {
    if (!row.id || !isLoanType(row.loan_type) || !isLoanStatus(row.status)) {
      return []
    }
    const balance = balancesByLoanId.get(row.id)
    const disbursed = toNumber(balance?.disbursed)
    const principalRepaid = toNumber(balance?.principal_repaid)
    const interestPaid = toNumber(balance?.interest_paid)
    const outstanding =
      balance?.outstanding != null
        ? toNumber(balance.outstanding)
        : roundMoney(disbursed - principalRepaid)
    const dates = entryDatesByLoan.get(row.id) ?? []

    return [
      {
        id: row.id,
        lenderName: row.lender_name.trim(),
        loanType: row.loan_type,
        reference: row.reference?.trim() ?? "",
        principal: toNumber(row.principal),
        startDate: dateInputValue(row.start_date),
        interestRate:
          row.interest_rate == null ? null : toNumber(row.interest_rate),
        termMonths: row.term_months ?? null,
        status: row.status,
        notes: row.notes ?? "",
        createdAt: row.created_at ?? "",
        updatedAt: row.updated_at ?? "",
        createdByName: row.created_by
          ? profileNames.get(row.created_by) ?? "User"
          : "User",
        disbursed,
        principalRepaid,
        interestPaid,
        outstanding,
        lastRepaymentOn: dateInputValue(balance?.last_repayment_on ?? ""),
        entryCount: entryCountByLoan.get(row.id) ?? 0,
        earliestEntryDate: earliestIsoDate(dates),
      },
    ]
  })

  const activeLoans: ActiveLoanOption[] = loans
    .filter((loan) => loan.status === "active")
    .map((loan) => ({
      id: loan.id,
      lenderName: loan.lenderName,
      loanType: loan.loanType,
      reference: loan.reference,
      principal: loan.principal,
      disbursed: loan.disbursed,
      principalRepaid: loan.principalRepaid,
      outstanding: loan.outstanding,
      startDate: loan.startDate,
      interestRate: loan.interestRate,
      termMonths: loan.termMonths,
    }))

  const kpis: LoansListKpis = {
    outstanding: roundMoney(
      loans.reduce((sum, loan) => sum + loan.outstanding, 0),
    ),
    activeCount: activeLoans.length,
    closedCount: loans.filter((loan) => loan.status === "closed").length,
    fiscalYear,
    principalRepaidYtd,
    interestPaidYtd,
  }

  const paymentMethods = mergeCategorySuggestions(
    methodRows.map((row) => row.name),
    entryRows.map((row) => row.payment_method ?? ""),
  )

  return {
    loans,
    activeLoans,
    entriesByLoan,
    kpis,
    bankAccounts,
    paymentMethods,
  }
}

export async function getLoansPage(options: {
  q?: string
  page?: number
  pageSize?: number
  sort?: SortState<LoanColumnId>
} = {}): Promise<{
  loans: LoanRow[]
  activeLoans: ActiveLoanOption[]
  kpis: LoansListKpis
  bankAccounts: BankAccountChoice[]
  paymentMethods: string[]
  total: number
  page: number
  pageCount: number
  error: string | null
}> {
  const fiscalYear = Number(businessTodayIsoDate().slice(0, 4))
  const sort = options.sort ?? defaultLoanSort
  const pageSize = options.pageSize ?? LIST_PAGE_SIZE
  const requestedPage = options.page ?? 1

  try {
    const data = await loadLoansDataset()
    const sorted = sortLoans(data.loans, sort)
    const filtered = filterRows(sorted, options.q ?? "", loanSearchText)
    const paged = paginateRows(filtered, requestedPage, pageSize)

    return {
      loans: paged.rows,
      activeLoans: data.activeLoans,
      kpis: data.kpis,
      bankAccounts: data.bankAccounts,
      paymentMethods: data.paymentMethods,
      total: paged.total,
      page: paged.currentPage,
      pageCount: paged.pageCount,
      error: null,
    }
  } catch (error) {
    console.error("[loans] Could not load loans.", error)
    return {
      loans: [],
      activeLoans: [],
      kpis: emptyKpis(fiscalYear),
      bankAccounts: [],
      paymentMethods: [],
      total: 0,
      page: 1,
      pageCount: 1,
      error: "Could not load loans.",
    }
  }
}

export async function getAllLoansForExport(options: {
  q?: string
  sort?: SortState<LoanColumnId>
} = {}): Promise<{
  loans: LoanRow[]
  error: string | null
}> {
  const sort = options.sort ?? defaultLoanSort
  try {
    const data = await loadLoansDataset()
    const sorted = sortLoans(data.loans, sort)
    const filtered = filterRows(sorted, options.q ?? "", loanSearchText)
    return { loans: filtered, error: null }
  } catch (error) {
    console.error("[loans] Could not export loans.", error)
    return { loans: [], error: "Could not export loans." }
  }
}

export async function getLoanDetail(loanId: string): Promise<{
  loan: LoanRow | null
  entries: LoanEntryRow[]
  activeLoans: ActiveLoanOption[]
  bankAccounts: BankAccountChoice[]
  paymentMethods: string[]
  error: string | null
}> {
  if (!isUuid(loanId)) {
    return {
      loan: null,
      entries: [],
      activeLoans: [],
      bankAccounts: [],
      paymentMethods: [],
      error: "That loan could not be found.",
    }
  }

  try {
    const data = await loadLoansDataset()
    const loan = data.loans.find((item) => item.id === loanId) ?? null
    if (!loan) {
      return {
        loan: null,
        entries: [],
        activeLoans: data.activeLoans,
        bankAccounts: data.bankAccounts,
        paymentMethods: data.paymentMethods,
        error: "That loan could not be found.",
      }
    }

    const entries = sortLoanEntries(
      data.entriesByLoan.get(loan.id) ?? [],
      defaultLoanEntrySort,
    )

    return {
      loan,
      entries,
      activeLoans: data.activeLoans,
      bankAccounts: data.bankAccounts,
      paymentMethods: data.paymentMethods,
      error: null,
    }
  } catch {
    return {
      loan: null,
      entries: [],
      activeLoans: [],
      bankAccounts: [],
      paymentMethods: [],
      error: "Could not load this loan.",
    }
  }
}
