"use server"

import { revalidatePath } from "next/cache"

import { cleanUpDeletedAttachmentFiles } from "@/lib/attachment-files"
import { getCurrentUser } from "@/lib/auth"
import { dbIssue, friendlyDbError } from "@/lib/db-errors"
import { isUuid } from "@/lib/ids"
import { overdraftMessage } from "@/lib/insufficient-balance"
import {
  ENTRY_BEFORE_START_MESSAGE,
  findLenderNameMatch,
  firstUnfundedRepaymentDate,
  isIsoBefore,
  isLoanType,
  LENDER_EXISTS_INACTIVE_MESSAGE,
  LENDER_EXISTS_PICK_MESSAGE,
  normalizeLenderName,
  parseInterestRate,
  parseNonNegativeAmount,
  parseTermMonths,
  REPAYMENT_BEFORE_FUNDS_MESSAGE,
  roundMoney,
  START_AFTER_ENTRY_MESSAGE,
} from "@/lib/loans"
import { moneyCents } from "@/lib/payment-status"
import { denyUnless } from "@/lib/permissions"
import {
  amountError,
  isFutureIsoDate,
  isIsoDate,
  MAX_AMOUNT,
  parseProjectValue,
} from "@/lib/project-validation"
import {
  eqVersion,
  missedUpdateMessage,
  staleWriteMessage,
  withVersion,
} from "@/lib/record-version"
import { resolveBankAccountId } from "@/lib/resolve-bank-account"
import { createAdminClient } from "@/lib/supabase/admin"
import { createClient } from "@/lib/supabase/server"
import { toNumber } from "@/lib/format"

export type LoanFormInput = {
  version?: string
  lenderId: string
  newLender?: {
    name: string
    lenderType: string
  }
  reference: string
  principal: string
  startDate: string
  interestRate: string
  termMonths: string
  notes: string
  receivedNow?: boolean
  bankAccountId?: string
  newAccountName?: string
  newBankName?: string
  paymentMethod?: string
}

export type LoanFormFieldErrors = {
  lenderId?: string
  newLenderName?: string
  newLenderType?: string
  reference?: string
  principal?: string
  startDate?: string
  interestRate?: string
  termMonths?: string
  notes?: string
  bankAccountId?: string
}

export type LoanFormResult = {
  error: string | null
  fieldErrors?: LoanFormFieldErrors
  loanId?: string
}

export type LoanDisbursementInput = {
  version?: string
  loanId: string
  entryDate: string
  amount: string
  bankAccountId: string
  newAccountName: string
  newBankName: string
  paymentMethod: string
  notes: string
}

export type LoanDisbursementFieldErrors = {
  entryDate?: string
  amount?: string
  bankAccountId?: string
  notes?: string
}

export type LoanDisbursementResult = {
  error: string | null
  fieldErrors?: LoanDisbursementFieldErrors
}

export type LoanRepaymentInput = {
  version?: string
  loanId: string
  entryDate: string
  principalAmount: string
  interestAmount: string
  bankAccountId: string
  newAccountName: string
  newBankName: string
  paymentMethod: string
  notes: string
}

export type LoanRepaymentFieldErrors = {
  loanId?: string
  entryDate?: string
  principalAmount?: string
  interestAmount?: string
  bankAccountId?: string
  notes?: string
}

export type LoanRepaymentResult = {
  error: string | null
  fieldErrors?: LoanRepaymentFieldErrors
  settledLoan?: {
    id: string
    lenderName: string
    version: string
  }
}

export type LoanMutationResult = {
  error: string | null
}

function revalidateLoans(loanId?: string) {
  revalidatePath("/accounts/loans")
  revalidatePath("/accounts/loans/[id]", "page")
  if (loanId) {
    revalidatePath(`/accounts/loans/${loanId}`)
  }
  revalidatePath("/accounts/loans/lenders")
  revalidatePath("/accounts/loans/lenders/[id]", "page")
  revalidatePath("/accounts/bank")
  revalidatePath("/dashboard")
  revalidatePath("/reports")
  revalidatePath("/reports", "layout")
}

async function cleanupOrphanLoan(
  supabase: Awaited<ReturnType<typeof createClient>>,
  loanId: string,
) {
  const removed = await supabase
    .from("loans")
    .delete()
    .eq("id", loanId)
    .select("id")
  if (!removed.error && removed.data && removed.data.length > 0) {
    return
  }
  const admin = createAdminClient()
  if (admin) {
    await admin.from("loans").delete().eq("id", loanId)
  }
}

async function cleanupOrphanLender(
  supabase: Awaited<ReturnType<typeof createClient>>,
  lenderId: string,
) {
  await supabase.from("lenders").delete().eq("id", lenderId)
}

export async function addLoan(input: LoanFormInput): Promise<LoanFormResult> {
  const denied = await denyUnless("loans", "add")
  if (denied) return { error: denied }
  return saveLoan(null, input)
}

export async function updateLoan(
  id: string,
  input: LoanFormInput,
): Promise<LoanFormResult> {
  const denied = await denyUnless("loans", "edit")
  if (denied) return { error: denied }
  if (!isUuid(id)) {
    return { error: "That loan could not be found." }
  }
  return saveLoan(id, input)
}

async function saveLoan(
  id: string | null,
  input: LoanFormInput,
): Promise<LoanFormResult> {
  const hasNewLender = input.newLender !== undefined
  const newLenderName = hasNewLender
    ? normalizeLenderName(input.newLender?.name ?? "")
    : ""
  const newLenderType = hasNewLender
    ? (input.newLender?.lenderType ?? "").trim()
    : ""
  const lenderIdInput = input.lenderId.trim()
  const reference = input.reference.trim()
  const startDate = input.startDate.trim()
  const notes = input.notes.trim()
  const principal = parseProjectValue(input.principal)
  const rateParsed = parseInterestRate(input.interestRate)
  const termParsed = parseTermMonths(input.termMonths)
  const receivedNow = id === null && input.receivedNow === true

  const fieldErrors: LoanFormFieldErrors = {}

  if (hasNewLender) {
    if (!newLenderName) {
      fieldErrors.newLenderName = "Enter the lender's name."
    } else if (newLenderName.length > 120) {
      fieldErrors.newLenderName =
        "Keep the lender name to 120 characters or fewer."
    }
    if (!isLoanType(newLenderType)) {
      fieldErrors.newLenderType = "Choose a lender type."
    }
  } else if (!isUuid(lenderIdInput)) {
    fieldErrors.lenderId = "Choose a lender."
  }

  if (reference.length > 80) {
    fieldErrors.reference = "Keep the reference to 80 characters or fewer."
  }

  const principalWhy = amountError(input.principal, "principal")
  if (principalWhy) {
    fieldErrors.principal = principalWhy
  } else if (principal === null || principal <= 0) {
    fieldErrors.principal = input.principal.trim()
      ? "Enter a principal greater than 0."
      : "Enter the principal amount."
  }

  if (!isIsoDate(startDate)) {
    fieldErrors.startDate = "Enter a start date."
  } else if (isFutureIsoDate(startDate)) {
    fieldErrors.startDate = "Start date can't be in the future."
  }

  if (rateParsed.error) {
    fieldErrors.interestRate = rateParsed.error
  }

  if (termParsed.error) {
    fieldErrors.termMonths = termParsed.error
  }

  if (notes.length > 1000) {
    fieldErrors.notes = "Keep notes to 1,000 characters or fewer."
  }

  if (
    Object.keys(fieldErrors).length > 0 ||
    principal === null ||
    principal <= 0
  ) {
    return { error: null, fieldErrors }
  }

  const supabase = await createClient()
  const user = await getCurrentUser()
  if (!user) {
    return { error: "You must be signed in." }
  }

  if (id) {
    const entriesRes = await supabase
      .from("loan_entries")
      .select("kind, entry_date, principal_amount")
      .eq("loan_id", id)

    if (entriesRes.error) {
      return { error: "Could not save this loan." }
    }

    let disbursed = 0
    let earliestEntryDate = ""
    for (const entry of entriesRes.data ?? []) {
      if (entry.kind === "disbursement") {
        disbursed = roundMoney(disbursed + toNumber(entry.principal_amount))
      }
      const d = (entry.entry_date ?? "").slice(0, 10)
      if (isIsoDate(d) && (!earliestEntryDate || d < earliestEntryDate)) {
        earliestEntryDate = d
      }
    }

    if (moneyCents(principal) < moneyCents(disbursed)) {
      return {
        error: null,
        fieldErrors: {
          principal: "Principal cannot be less than the amount already received.",
        },
      }
    }

    if (earliestEntryDate && startDate > earliestEntryDate) {
      return {
        error: null,
        fieldErrors: {
          startDate: START_AFTER_ENTRY_MESSAGE,
        },
      }
    }
  }

  let resolvedLenderId = lenderIdInput
  let createdLenderId: string | null = null

  if (hasNewLender) {
    const existingLenders = await supabase
      .from("lenders")
      .select("id, name, is_active")
    if (existingLenders.error) {
      return { error: "Could not save this loan." }
    }
    const match = findLenderNameMatch(existingLenders.data ?? [], newLenderName)
    if (match) {
      return {
        error: null,
        fieldErrors: {
          newLenderName: !match.isActive
            ? LENDER_EXISTS_INACTIVE_MESSAGE
            : LENDER_EXISTS_PICK_MESSAGE,
        },
      }
    }

    const lenderInsert = await supabase
      .from("lenders")
      .insert({ name: newLenderName, lender_type: newLenderType })
      .select("id")
      .single()

    if (lenderInsert.error || !lenderInsert.data?.id) {
      const issue = dbIssue(lenderInsert.error)
      if (issue?.field === "name") {
        return { error: null, fieldErrors: { newLenderName: issue.message } }
      }
      if (issue?.field === "lenderType") {
        return { error: null, fieldErrors: { newLenderType: issue.message } }
      }
      return {
        error: friendlyDbError(
          lenderInsert.error,
          "Could not save this loan.",
        ),
      }
    }

    resolvedLenderId = lenderInsert.data.id
    createdLenderId = lenderInsert.data.id
  }

  let resolvedBankId: string | null = null
  if (receivedNow) {
    const bank = await resolveBankAccountId(
      supabase,
      input.bankAccountId ?? "",
      input.newAccountName ?? "",
      input.newBankName ?? "",
      { requireActive: true },
    )
    if (bank.fieldError) {
      if (createdLenderId) {
        await cleanupOrphanLender(supabase, createdLenderId)
      }
      return { error: null, fieldErrors: { bankAccountId: bank.fieldError } }
    }
    if (bank.error || !bank.id) {
      if (createdLenderId) {
        await cleanupOrphanLender(supabase, createdLenderId)
      }
      return { error: bank.error ?? "Could not save this loan." }
    }
    resolvedBankId = bank.id
  }

  const values = {
    lender_id: resolvedLenderId,
    reference: reference || null,
    principal,
    start_date: startDate,
    interest_rate: rateParsed.value,
    term_months: termParsed.value,
    notes: notes || null,
  }

  if (id) {
    const { data, error } = await eqVersion(
      supabase
        .from("loans")
        .update(withVersion(values, input.version))
        .eq("id", id),
      input.version,
    ).select("id")

    if (error) {
      if (createdLenderId) {
        await cleanupOrphanLender(supabase, createdLenderId)
      }
      const stale = staleWriteMessage(error)
      if (stale) return { error: stale }
      const issue = dbIssue(error)
      if (issue?.field === "startDate") {
        return { error: null, fieldErrors: { startDate: issue.message } }
      }
      if (issue?.field === "principal") {
        return { error: null, fieldErrors: { principal: issue.message } }
      }
      if (
        issue?.field === "lenderId" ||
        issue?.message === "Lender could not be found."
      ) {
        return { error: null, fieldErrors: { lenderId: issue.message } }
      }
      return { error: friendlyDbError(error, "Could not save this loan.") }
    }

    if (!data || data.length === 0) {
      if (createdLenderId) {
        await cleanupOrphanLender(supabase, createdLenderId)
      }
      return {
        error: missedUpdateMessage(input.version, "That loan could not be found."),
      }
    }

    revalidateLoans(id)
    return { error: null, loanId: id }
  }

  const inserted = await supabase
    .from("loans")
    .insert({ ...values, status: "active" })
    .select("id")
    .single()

  if (inserted.error || !inserted.data?.id) {
    if (createdLenderId) {
      await cleanupOrphanLender(supabase, createdLenderId)
    }
    const issue = dbIssue(inserted.error)
    if (issue?.field === "startDate") {
      return { error: null, fieldErrors: { startDate: issue.message } }
    }
    if (
      issue?.field === "lenderId" ||
      issue?.message === "Lender could not be found."
    ) {
      return { error: null, fieldErrors: { lenderId: issue.message } }
    }
    return {
      error: friendlyDbError(inserted.error, "Could not save this loan."),
    }
  }

  const createdLoanId = inserted.data.id

  if (receivedNow && resolvedBankId) {
    const entryInsert = await supabase.from("loan_entries").insert({
      loan_id: createdLoanId,
      kind: "disbursement",
      entry_date: startDate,
      bank_account_id: resolvedBankId,
      principal_amount: principal,
      interest_amount: 0,
      payment_method: input.paymentMethod?.trim() || null,
      notes: notes || null,
    })

    if (entryInsert.error) {
      await cleanupOrphanLoan(supabase, createdLoanId)
      if (createdLenderId) {
        await cleanupOrphanLender(supabase, createdLenderId)
      }
      const issue = dbIssue(entryInsert.error)
      if (issue?.field === "bankAccountId") {
        return {
          error: issue.message,
          fieldErrors: { bankAccountId: issue.message },
        }
      }
      if (issue?.field === "entryDate") {
        return {
          error: null,
          fieldErrors: { startDate: issue.message },
        }
      }
      return {
        error: friendlyDbError(
          entryInsert.error,
          "Could not record the initial loan receipt.",
        ),
      }
    }
  }

  revalidateLoans(createdLoanId)
  return { error: null, loanId: createdLoanId }
}

export async function closeLoan(
  id: string,
  version?: string,
): Promise<LoanMutationResult> {
  return updateLoanStatus(id, "closed", version)
}

export async function reopenLoan(
  id: string,
  version?: string,
): Promise<LoanMutationResult> {
  return updateLoanStatus(id, "active", version)
}

async function updateLoanStatus(
  id: string,
  status: "active" | "closed",
  version?: string,
): Promise<LoanMutationResult> {
  const denied = await denyUnless("loans", "edit")
  if (denied) return { error: denied }
  if (!isUuid(id)) {
    return { error: "That loan could not be found." }
  }

  const supabase = await createClient()
  const user = await getCurrentUser()
  if (!user) {
    return { error: "You must be signed in." }
  }

  if (status === "closed") {
    const balance = await supabase
      .from("loan_balances")
      .select("outstanding")
      .eq("loan_id", id)
      .maybeSingle()
    if (!balance.error && balance.data && moneyCents(toNumber(balance.data.outstanding)) > 0) {
      return {
        error: "You can only close a loan when outstanding principal is 0.",
      }
    }
  }

  const { data, error } = await eqVersion(
    supabase
      .from("loans")
      .update(withVersion({ status }, version))
      .eq("id", id),
    version,
  ).select("id")

  if (error) {
    const stale = staleWriteMessage(error)
    if (stale) return { error: stale }
    return {
      error: friendlyDbError(
        error,
        status === "closed"
          ? "Could not close this loan."
          : "Could not reopen this loan.",
      ),
    }
  }

  if (!data || data.length === 0) {
    return {
      error: missedUpdateMessage(version, "That loan could not be found."),
    }
  }

  revalidateLoans(id)
  return { error: null }
}

export async function deleteLoan(id: string): Promise<LoanMutationResult> {
  const denied = await denyUnless("loans", "delete")
  if (denied) return { error: denied }
  if (!isUuid(id)) {
    return { error: "That loan could not be found." }
  }

  const supabase = await createClient()
  const user = await getCurrentUser()
  if (!user) {
    return { error: "You must be signed in." }
  }

  const { data, error } = await supabase
    .from("loans")
    .delete()
    .eq("id", id)
    .select("id")

  if (error) {
    return { error: friendlyDbError(error, "Could not delete this loan.") }
  }

  if (!data || data.length === 0) {
    return { error: "That loan could not be found." }
  }

  cleanUpDeletedAttachmentFiles()
  revalidateLoans()
  return { error: null }
}

export async function addLoanDisbursement(
  input: LoanDisbursementInput,
): Promise<LoanDisbursementResult> {
  const denied = await denyUnless("loans", "add")
  if (denied) return { error: denied }
  return saveLoanDisbursement(null, input)
}

export async function updateLoanDisbursement(
  id: string,
  input: LoanDisbursementInput,
): Promise<LoanDisbursementResult> {
  const denied = await denyUnless("loans", "edit")
  if (denied) return { error: denied }
  if (!isUuid(id)) {
    return { error: "That loan entry could not be found." }
  }
  return saveLoanDisbursement(id, input)
}

async function saveLoanDisbursement(
  id: string | null,
  input: LoanDisbursementInput,
): Promise<LoanDisbursementResult> {
  const loanId = input.loanId.trim()
  const entryDate = input.entryDate.trim()
  const notes = input.notes.trim()
  const paymentMethod = input.paymentMethod.trim()
  const amount = parseProjectValue(input.amount)
  const fieldErrors: LoanDisbursementFieldErrors = {}

  if (!isUuid(loanId)) {
    return { error: "Choose a valid loan." }
  }

  if (!isIsoDate(entryDate)) {
    fieldErrors.entryDate = "Enter a date."
  } else if (isFutureIsoDate(entryDate)) {
    fieldErrors.entryDate = "Entry date can't be in the future."
  }

  const amtWhy = amountError(input.amount, "amount")
  if (amtWhy) {
    fieldErrors.amount = amtWhy
  } else if (amount === null || amount <= 0) {
    fieldErrors.amount = input.amount.trim()
      ? "Enter an amount greater than 0."
      : "Enter an amount."
  }

  if (notes.length > 1000) {
    fieldErrors.notes = "Keep notes to 1,000 characters or fewer."
  }

  if (Object.keys(fieldErrors).length > 0 || amount === null || amount <= 0) {
    return { error: null, fieldErrors }
  }

  const supabase = await createClient()
  const user = await getCurrentUser()
  if (!user) {
    return { error: "You must be signed in." }
  }

  const [loanRes, entriesRes] = await Promise.all([
    supabase
      .from("loans")
      .select("id, status, principal, start_date")
      .eq("id", loanId)
      .maybeSingle(),
    supabase
      .from("loan_entries")
      .select("id, kind, entry_date, principal_amount, bank_account_id")
      .eq("loan_id", loanId),
  ])

  if (loanRes.error || !loanRes.data) {
    return { error: "That loan could not be found." }
  }
  if (entriesRes.error) {
    return { error: "Could not save this disbursement." }
  }

  const loan = loanRes.data
  if (!id && loan.status === "closed") {
    return { error: "This loan is closed. Reopen it first." }
  }

  const startDate = loan.start_date.slice(0, 10)
  if (isIsoBefore(entryDate, startDate)) {
    return {
      error: null,
      fieldErrors: { entryDate: ENTRY_BEFORE_START_MESSAGE },
    }
  }

  let otherDisbursed = 0
  let repaid = 0
  let existingRow: {
    id: string
    kind: string
    entry_date: string
    principal_amount: number
    bank_account_id: string
  } | null = null

  for (const row of entriesRes.data ?? []) {
    if (id && row.id === id) {
      existingRow = row
      continue
    }
    if (row.kind === "disbursement") {
      otherDisbursed = roundMoney(otherDisbursed + toNumber(row.principal_amount))
    } else if (row.kind === "repayment") {
      repaid = roundMoney(repaid + toNumber(row.principal_amount))
    }
  }

  if (id && (!existingRow || existingRow.kind !== "disbursement")) {
    return { error: "That disbursement could not be found." }
  }

  const nextDisbursed = roundMoney(otherDisbursed + amount)
  if (moneyCents(nextDisbursed) > moneyCents(toNumber(loan.principal))) {
    return {
      error: null,
      fieldErrors: {
        amount: "That is more than the principal. Edit the loan first.",
      },
    }
  }
  if (moneyCents(repaid) > moneyCents(nextDisbursed)) {
    return {
      error: null,
      fieldErrors: {
        amount: "That repays more principal than is still owed.",
      },
    }
  }

  const nextEntries = [
    ...(entriesRes.data ?? [])
      .filter((row) => !id || row.id !== id)
      .map((row) => ({
        kind: row.kind,
        entryDate: (row.entry_date ?? "").slice(0, 10),
        principal: toNumber(row.principal_amount),
      })),
    { kind: "disbursement", entryDate, principal: amount },
  ]
  if (firstUnfundedRepaymentDate(nextEntries) !== null) {
    return {
      error: null,
      fieldErrors: { entryDate: REPAYMENT_BEFORE_FUNDS_MESSAGE },
    }
  }

  const bank = await resolveBankAccountId(
    supabase,
    input.bankAccountId,
    input.newAccountName,
    input.newBankName,
    {
      requireActive:
        !existingRow || existingRow.bank_account_id !== input.bankAccountId.trim(),
    },
  )
  if (bank.fieldError) {
    return { error: null, fieldErrors: { bankAccountId: bank.fieldError } }
  }
  if (bank.error || !bank.id) {
    return { error: bank.error ?? "Could not save this disbursement." }
  }

  if (id && existingRow) {
    const oldAmount = toNumber(existingRow.principal_amount)
    if (existingRow.bank_account_id !== bank.id) {
      const oldOverdraft = await overdraftMessage(supabase, {
        accountId: existingRow.bank_account_id,
        needed: oldAmount,
      })
      if (oldOverdraft) {
        return {
          error: oldOverdraft,
          fieldErrors: { bankAccountId: oldOverdraft },
        }
      }
    } else if (amount < oldAmount) {
      const reduction = roundMoney(oldAmount - amount)
      const shrinkOverdraft = await overdraftMessage(supabase, {
        accountId: bank.id,
        needed: reduction,
      })
      if (shrinkOverdraft) {
        return {
          error: shrinkOverdraft,
          fieldErrors: { amount: shrinkOverdraft },
        }
      }
    }
  }

  const values = {
    entry_date: entryDate,
    bank_account_id: bank.id,
    principal_amount: amount,
    interest_amount: 0,
    payment_method: paymentMethod || null,
    notes: notes || null,
  }

  const { data, error } = id
    ? await eqVersion(
        supabase
          .from("loan_entries")
          .update(withVersion(values, input.version))
          .eq("id", id),
        input.version,
      ).select("id")
    : await supabase
        .from("loan_entries")
        .insert({
          ...values,
          loan_id: loanId,
          kind: "disbursement",
        })
        .select("id")

  if (error) {
    const stale = staleWriteMessage(error)
    if (stale) return { error: stale }
    const issue = dbIssue(error)
    if (issue?.field === "entryDate") {
      return { error: null, fieldErrors: { entryDate: issue.message } }
    }
    if (issue?.field === "bankAccountId") {
      return {
        error: issue.message,
        fieldErrors: { bankAccountId: issue.message },
      }
    }
    return {
      error: friendlyDbError(error, "Could not save this disbursement."),
    }
  }

  if (!data || data.length === 0) {
    return {
      error: missedUpdateMessage(
        id ? input.version : undefined,
        "That disbursement could not be found.",
      ),
    }
  }

  revalidateLoans(loanId)
  return { error: null }
}

export async function addLoanRepayment(
  input: LoanRepaymentInput,
): Promise<LoanRepaymentResult> {
  const denied = await denyUnless("loans", "add")
  if (denied) return { error: denied }
  return saveLoanRepayment(null, input)
}

export async function updateLoanRepayment(
  id: string,
  input: LoanRepaymentInput,
): Promise<LoanRepaymentResult> {
  const denied = await denyUnless("loans", "edit")
  if (denied) return { error: denied }
  if (!isUuid(id)) {
    return { error: "That repayment could not be found." }
  }
  return saveLoanRepayment(id, input)
}

async function saveLoanRepayment(
  id: string | null,
  input: LoanRepaymentInput,
): Promise<LoanRepaymentResult> {
  const loanId = input.loanId.trim()
  const entryDate = input.entryDate.trim()
  const notes = input.notes.trim()
  const paymentMethod = input.paymentMethod.trim()
  const principalParsed = parseNonNegativeAmount(
    input.principalAmount,
    "principal",
  )
  const interestParsed = parseNonNegativeAmount(
    input.interestAmount,
    "interest",
  )

  const fieldErrors: LoanRepaymentFieldErrors = {}

  if (!isUuid(loanId)) {
    fieldErrors.loanId = "Choose an active loan."
  }

  if (!isIsoDate(entryDate)) {
    fieldErrors.entryDate = "Enter a date."
  } else if (isFutureIsoDate(entryDate)) {
    fieldErrors.entryDate = "Entry date can't be in the future."
  }

  if (principalParsed.error) {
    fieldErrors.principalAmount = principalParsed.error
  }
  if (interestParsed.error) {
    fieldErrors.interestAmount = interestParsed.error
  }

  const principalAmount = principalParsed.value ?? 0
  const interestAmount = interestParsed.value ?? 0
  const totalAmount = roundMoney(principalAmount + interestAmount)

  if (!principalParsed.error && !interestParsed.error) {
    if (totalAmount <= 0) {
      fieldErrors.principalAmount =
        "Enter a principal or interest amount greater than 0."
    } else if (totalAmount > MAX_AMOUNT) {
      fieldErrors.principalAmount =
        "Total repayment cannot exceed ৳99,99,99,999.99."
    }
  }

  if (notes.length > 1000) {
    fieldErrors.notes = "Keep notes to 1,000 characters or fewer."
  }

  if (
    Object.keys(fieldErrors).length > 0 ||
    principalParsed.value === null ||
    interestParsed.value === null
  ) {
    return { error: null, fieldErrors }
  }

  const supabase = await createClient()
  const user = await getCurrentUser()
  if (!user) {
    return { error: "You must be signed in." }
  }

  const [loanRes, entriesRes] = await Promise.all([
    supabase
      .from("loans")
      .select("id, lender_name, status, start_date, updated_at")
      .eq("id", loanId)
      .maybeSingle(),
    supabase
      .from("loan_entries")
      .select("id, kind, entry_date, principal_amount, interest_amount, amount, bank_account_id")
      .eq("loan_id", loanId),
  ])

  if (loanRes.error || !loanRes.data) {
    return { error: "That loan could not be found." }
  }
  if (entriesRes.error) {
    return { error: "Could not save this repayment." }
  }

  const loan = loanRes.data
  if (!id && loan.status === "closed") {
    return { error: "This loan is closed. Reopen it first." }
  }

  const startDate = loan.start_date.slice(0, 10)
  if (isIsoBefore(entryDate, startDate)) {
    return {
      error: null,
      fieldErrors: { entryDate: ENTRY_BEFORE_START_MESSAGE },
    }
  }

  let disbursed = 0
  let otherRepaid = 0
  let existingRow: {
    id: string
    kind: string
    entry_date: string
    principal_amount: number
    amount: number
    bank_account_id: string
  } | null = null

  for (const row of entriesRes.data ?? []) {
    if (id && row.id === id) {
      existingRow = row
      continue
    }
    if (row.kind === "disbursement") {
      disbursed = roundMoney(disbursed + toNumber(row.principal_amount))
    } else if (row.kind === "repayment") {
      otherRepaid = roundMoney(otherRepaid + toNumber(row.principal_amount))
    }
  }

  if (id && (!existingRow || existingRow.kind !== "repayment")) {
    return { error: "That repayment could not be found." }
  }

  const owedBeforeThis = roundMoney(Math.max(0, disbursed - otherRepaid))
  if (moneyCents(principalAmount) > moneyCents(owedBeforeThis)) {
    return {
      error: null,
      fieldErrors: {
        principalAmount: "That repays more principal than is still owed.",
      },
    }
  }

  const nextEntries = [
    ...(entriesRes.data ?? [])
      .filter((row) => !id || row.id !== id)
      .map((row) => ({
        kind: row.kind,
        entryDate: (row.entry_date ?? "").slice(0, 10),
        principal: toNumber(row.principal_amount),
      })),
    { kind: "repayment", entryDate, principal: principalAmount },
  ]
  if (firstUnfundedRepaymentDate(nextEntries) !== null) {
    return {
      error: null,
      fieldErrors: { entryDate: REPAYMENT_BEFORE_FUNDS_MESSAGE },
    }
  }

  const bank = await resolveBankAccountId(
    supabase,
    input.bankAccountId,
    input.newAccountName,
    input.newBankName,
    {
      requireActive:
        !existingRow || existingRow.bank_account_id !== input.bankAccountId.trim(),
    },
  )
  if (bank.fieldError) {
    return { error: null, fieldErrors: { bankAccountId: bank.fieldError } }
  }
  if (bank.error || !bank.id) {
    return { error: bank.error ?? "Could not save this repayment." }
  }

  const release =
    id && existingRow && existingRow.bank_account_id === bank.id
      ? toNumber(existingRow.amount)
      : 0

  const overdraft = await overdraftMessage(supabase, {
    accountId: bank.id,
    needed: totalAmount,
    release,
  })
  if (overdraft) {
    return {
      error: overdraft,
      fieldErrors: { bankAccountId: overdraft, principalAmount: overdraft },
    }
  }

  const values = {
    entry_date: entryDate,
    bank_account_id: bank.id,
    principal_amount: principalAmount,
    interest_amount: interestAmount,
    payment_method: paymentMethod || null,
    notes: notes || null,
  }

  const { data, error } = id
    ? await eqVersion(
        supabase
          .from("loan_entries")
          .update(withVersion(values, input.version))
          .eq("id", id),
        input.version,
      ).select("id")
    : await supabase
        .from("loan_entries")
        .insert({
          ...values,
          loan_id: loanId,
          kind: "repayment",
        })
        .select("id")

  if (error) {
    const stale = staleWriteMessage(error)
    if (stale) return { error: stale }
    const issue = dbIssue(error)
    if (issue?.field === "entryDate") {
      return { error: null, fieldErrors: { entryDate: issue.message } }
    }
    if (issue?.field === "bankAccountId") {
      return {
        error: issue.message,
        fieldErrors: { bankAccountId: issue.message },
      }
    }
    return {
      error: friendlyDbError(error, "Could not save this repayment."),
    }
  }

  if (!data || data.length === 0) {
    return {
      error: missedUpdateMessage(
        id ? input.version : undefined,
        "That repayment could not be found.",
      ),
    }
  }

  revalidateLoans(loanId)

  const remainingAfter = roundMoney(owedBeforeThis - principalAmount)
  const settledLoan =
    loan.status === "active" &&
    moneyCents(disbursed) > 0 &&
    moneyCents(remainingAfter) === 0
      ? {
          id: loan.id,
          lenderName: loan.lender_name,
          version: loan.updated_at,
        }
      : undefined

  return { error: null, settledLoan }
}

export async function deleteLoanEntry(id: string): Promise<LoanMutationResult> {
  const denied = await denyUnless("loans", "delete")
  if (denied) return { error: denied }
  if (!isUuid(id)) {
    return { error: "That loan entry could not be found." }
  }

  const supabase = await createClient()
  const user = await getCurrentUser()
  if (!user) {
    return { error: "You must be signed in." }
  }

  const existing = await supabase
    .from("loan_entries")
    .select("id, loan_id, kind, principal_amount, bank_account_id")
    .eq("id", id)
    .maybeSingle()

  if (existing.error || !existing.data) {
    return { error: "That loan entry could not be found." }
  }

  if (existing.data.kind === "disbursement") {
    const siblingEntries = await supabase
      .from("loan_entries")
      .select("id, kind, entry_date, principal_amount")
      .eq("loan_id", existing.data.loan_id)
    if (siblingEntries.error) {
      return { error: "Could not delete this loan entry." }
    }
    const remainingEntries = (siblingEntries.data ?? [])
      .filter((row) => row.id !== id)
      .map((row) => ({
        kind: row.kind,
        entryDate: (row.entry_date ?? "").slice(0, 10),
        principal: toNumber(row.principal_amount),
      }))
    if (firstUnfundedRepaymentDate(remainingEntries) !== null) {
      return { error: REPAYMENT_BEFORE_FUNDS_MESSAGE }
    }

    const overdraft = await overdraftMessage(supabase, {
      accountId: existing.data.bank_account_id,
      needed: toNumber(existing.data.principal_amount),
    })
    if (overdraft) {
      return { error: overdraft }
    }
  }

  const loanId = existing.data.loan_id

  const { data, error } = await supabase
    .from("loan_entries")
    .delete()
    .eq("id", id)
    .select("id")

  if (error) {
    return {
      error: friendlyDbError(error, "Could not delete this loan entry."),
    }
  }

  if (!data || data.length === 0) {
    return { error: "That loan entry could not be found." }
  }

  cleanUpDeletedAttachmentFiles()
  revalidateLoans(loanId)
  return { error: null }
}
