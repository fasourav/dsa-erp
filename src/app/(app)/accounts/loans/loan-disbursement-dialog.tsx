"use client"

import { useState, useTransition } from "react"

import {
  addLoanDisbursement,
  updateLoanDisbursement,
  type LoanDisbursementFieldErrors,
} from "@/app/(app)/accounts/loans/actions"
import { BankAccountField } from "@/components/bank-account-field"
import { Money } from "@/components/money"
import { MoneyInput } from "@/components/money-input"
import { NameCombobox } from "@/components/name-combobox"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogBody,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import {
  defaultBankAccountId,
  type BankAccountChoice,
} from "@/lib/bank-account"
import { formatIsoDate } from "@/lib/format"
import {
  ENTRY_BEFORE_START_MESSAGE,
  isIsoBefore,
  roundMoney,
  type LoanEntryRow,
  type LoanRow,
} from "@/lib/loans"
import { moneyCents } from "@/lib/payment-status"
import {
  amountError,
  isFutureIsoDate,
  isIsoDate,
  parseProjectValue,
  todayIsoDate,
} from "@/lib/project-validation"
import { formatRecordedAt } from "@/lib/recorded-at"
import { savedToast } from "@/lib/saved"
import { useRecordVersion } from "@/lib/use-record-version"

export function LoanDisbursementDialog({
  open,
  onOpenChange,
  loan,
  entry,
  bankAccounts,
  paymentMethods,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  loan: LoanRow
  entry: LoanEntryRow | null
  bankAccounts: readonly BankAccountChoice[]
  paymentMethods: readonly string[]
}) {
  const entryId = entry?.id ?? null
  const version = useRecordVersion("loan_entries", entryId, open)
  const today = todayIsoDate()
  const maxRemaining = entry
    ? roundMoney(Math.max(0, loan.principal - (loan.disbursed - entry.principalAmount)))
    : roundMoney(Math.max(0, loan.principal - loan.disbursed))

  const [amount, setAmount] = useState(
    entry
      ? String(entry.principalAmount)
      : maxRemaining > 0
        ? String(maxRemaining)
        : "",
  )
  const [entryDate, setEntryDate] = useState(entry?.entryDate || today)
  const [bankAccountId, setBankAccountId] = useState(
    defaultBankAccountId(bankAccounts, entry?.bankAccountId ?? ""),
  )
  const [accountName, setAccountName] = useState("Operating account")
  const [bankName, setBankName] = useState("")
  const [paymentMethod, setPaymentMethod] = useState(entry?.paymentMethod ?? "")
  const [notes, setNotes] = useState(entry?.notes ?? "")
  const [attempted, setAttempted] = useState(false)
  const [serverErrors, setServerErrors] = useState<LoanDisbursementFieldErrors>(
    {},
  )
  const [formError, setFormError] = useState<string | null>(null)
  const [pending, startSubmit] = useTransition()

  const parsedAmount = parseProjectValue(amount)
  const hasAccounts =
    bankAccounts.some((account) => account.isActive) || Boolean(bankAccountId)

  const dateClientError = (() => {
    if (!attempted) return null
    if (!isIsoDate(entryDate)) return "Enter a date."
    if (isFutureIsoDate(entryDate)) return "Entry date can't be in the future."
    if (isIsoBefore(entryDate, loan.startDate)) return ENTRY_BEFORE_START_MESSAGE
    return null
  })()
  const dateError = serverErrors.entryDate ?? dateClientError

  const amountClientError = (() => {
    if (!attempted) return null
    const why = amountError(amount, "amount")
    if (why) return why
    if (parsedAmount === null || parsedAmount <= 0) {
      return amount.trim() ? "Enter an amount greater than 0." : "Enter an amount."
    }
    if (moneyCents(parsedAmount) > moneyCents(maxRemaining)) {
      return "That is more than the principal. Edit the loan first."
    }
    return null
  })()
  const amtError = serverErrors.amount ?? amountClientError

  function handleOpenChange(nextOpen: boolean) {
    if (!nextOpen && pending) return
    onOpenChange(nextOpen)
  }

  function handleSubmit() {
    setAttempted(true)
    setServerErrors({})
    setFormError(null)

    if (
      !isIsoDate(entryDate) ||
      isFutureIsoDate(entryDate) ||
      isIsoBefore(entryDate, loan.startDate) ||
      Boolean(amountError(amount, "amount")) ||
      parsedAmount === null ||
      parsedAmount <= 0 ||
      moneyCents(parsedAmount) > moneyCents(maxRemaining)
    ) {
      return
    }

    if (hasAccounts && !bankAccountId) {
      setServerErrors({ bankAccountId: "Choose a bank account." })
      return
    }
    if (!hasAccounts && !accountName.trim()) {
      setServerErrors({ bankAccountId: "Enter an account name." })
      return
    }

    const payload = {
      loanId: loan.id,
      entryDate,
      amount: amount.trim(),
      bankAccountId,
      newAccountName: hasAccounts ? "" : accountName.trim(),
      newBankName: hasAccounts ? "" : bankName.trim(),
      paymentMethod: paymentMethod.trim(),
      notes: notes.trim(),
    }

    startSubmit(async () => {
      try {
        const result = entryId
          ? await updateLoanDisbursement(entryId, { ...payload, version })
          : await addLoanDisbursement(payload)

        if (result.fieldErrors) setServerErrors(result.fieldErrors)
        if (result.error) setFormError(result.error)
        if (result.fieldErrors || result.error) return

        savedToast()
        onOpenChange(false)
      } catch {
        setFormError("Could not save this disbursement.")
      }
    })
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className="overflow-hidden sm:max-w-lg"
        mobileLayout="nav"
        showCloseButton={!pending}
      >
        <DialogHeader>
          <DialogTitle>
            {entryId ? "Edit Disbursement" : "Record Disbursement"}
          </DialogTitle>
        </DialogHeader>
        <DialogBody className="flex flex-col gap-4">
          {entry ? (
            <p className="text-label text-muted-foreground">
              {entry.createdByName} · {formatRecordedAt(entry.createdAt)}
            </p>
          ) : (
            <p className="text-label text-muted-foreground">
              {loan.lenderName} · Remaining principal to receive:{" "}
              <Money value={maxRemaining} className="font-semibold text-foreground" />
            </p>
          )}
          <FieldGroup layout="inset">
            <Field span="half" data-invalid={Boolean(amtError) || undefined}>
              <FieldLabel htmlFor="disbursement-amount">Amount</FieldLabel>
              <MoneyInput
                id="disbursement-amount"
                enterKeyHint="next"
                value={amount}
                disabled={pending}
                aria-invalid={Boolean(amtError)}
                onValueChange={setAmount}
              />
              {amtError ? <FieldError>{amtError}</FieldError> : null}
            </Field>
            <Field span="half" data-invalid={Boolean(dateError) || undefined}>
              <FieldLabel htmlFor="disbursement-date">Date</FieldLabel>
              <Input
                id="disbursement-date"
                type="date"
                min={loan.startDate}
                max={today}
                value={entryDate}
                disabled={pending}
                aria-invalid={Boolean(dateError)}
                onChange={(event) => setEntryDate(event.target.value)}
              />
              {dateError ? <FieldError>{dateError}</FieldError> : null}
              <FieldDescription>
                From {formatIsoDate(loan.startDate)} to {formatIsoDate(today)}.
              </FieldDescription>
            </Field>
            <div className="px-4 py-2.5 md:col-span-2 md:p-0">
              <BankAccountField
                idPrefix="disbursement"
                label="Into Bank Account"
                accounts={bankAccounts}
                accountId={bankAccountId}
                onAccountIdChange={setBankAccountId}
                accountName={accountName}
                onAccountNameChange={setAccountName}
                bankName={bankName}
                onBankNameChange={setBankName}
                disabled={pending}
                error={serverErrors.bankAccountId ?? null}
              />
            </div>
            <Field>
              <FieldLabel htmlFor="disbursement-method">
                Payment Method (Optional)
              </FieldLabel>
              <NameCombobox
                id="disbursement-method"
                value={paymentMethod}
                names={paymentMethods}
                disabled={pending}
                placeholder="Search Payment Methods"
                onValueChange={setPaymentMethod}
              />
            </Field>
            <Field data-invalid={Boolean(serverErrors.notes) || undefined}>
              <FieldLabel htmlFor="disbursement-notes">Notes</FieldLabel>
              <Textarea
                id="disbursement-notes"
                maxLength={1000}
                value={notes}
                disabled={pending}
                placeholder="Tranche or disbursement reference"
                onChange={(event) => setNotes(event.target.value)}
              />
              {serverErrors.notes ? (
                <FieldError>{serverErrors.notes}</FieldError>
              ) : null}
            </Field>
          </FieldGroup>
          {formError ? (
            <p role="alert" className="px-1 text-sm text-destructive md:px-0">
              {formError}
            </p>
          ) : null}
        </DialogBody>
        <DialogFooter>
          <DialogClose
            render={
              <Button type="button" variant="outline" disabled={pending} />
            }
          >
            Cancel
          </DialogClose>
          <Button type="button" disabled={pending} onClick={handleSubmit}>
            {pending
              ? "Saving…"
              : entryId
                ? "Save Changes"
                : "Save Disbursement"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
