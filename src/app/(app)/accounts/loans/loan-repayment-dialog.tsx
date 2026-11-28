"use client"

import { useMemo, useState, useTransition } from "react"

import {
  addLoanRepayment,
  updateLoanRepayment,
  type LoanRepaymentFieldErrors,
  type LoanRepaymentResult,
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import {
  defaultBankAccountId,
  type BankAccountChoice,
} from "@/lib/bank-account"
import { formatIsoDate, formatMoney } from "@/lib/format"
import {
  ENTRY_BEFORE_START_MESSAGE,
  estimatedEmiSplit,
  isIsoBefore,
  parseNonNegativeAmount,
  roundMoney,
  type ActiveLoanOption,
  type LoanEntryRow,
} from "@/lib/loans"
import { moneyCents } from "@/lib/payment-status"
import {
  isFutureIsoDate,
  isIsoDate,
  MAX_AMOUNT,
  todayIsoDate,
} from "@/lib/project-validation"
import { formatRecordedAt } from "@/lib/recorded-at"
import { savedToast } from "@/lib/saved"
import { useRecordVersion } from "@/lib/use-record-version"

export function LoanRepaymentDialog({
  open,
  onOpenChange,
  activeLoans,
  defaultLoanId,
  fixedLoan,
  entry,
  bankAccounts,
  paymentMethods,
  onSettled,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  activeLoans: readonly ActiveLoanOption[]
  defaultLoanId?: string | null
  fixedLoan?: ActiveLoanOption | null
  entry: LoanEntryRow | null
  bankAccounts: readonly BankAccountChoice[]
  paymentMethods: readonly string[]
  onSettled?: (settled: NonNullable<LoanRepaymentResult["settledLoan"]>) => void
}) {
  const entryId = entry?.id ?? null
  const version = useRecordVersion("loan_entries", entryId, open)
  const today = todayIsoDate()

  const loanChoices = useMemo(() => {
    if (fixedLoan && !activeLoans.some((item) => item.id === fixedLoan.id)) {
      return [fixedLoan, ...activeLoans]
    }
    return activeLoans
  }, [activeLoans, fixedLoan])

  const initialLoanId =
    entry?.loanId ||
    fixedLoan?.id ||
    defaultLoanId ||
    loanChoices[0]?.id ||
    ""

  const [loanId, setLoanId] = useState(initialLoanId)
  const [principalAmount, setPrincipalAmount] = useState(
    entry ? String(entry.principalAmount) : "",
  )
  const [interestAmount, setInterestAmount] = useState(
    entry ? String(entry.interestAmount) : "0",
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
  const [serverErrors, setServerErrors] = useState<LoanRepaymentFieldErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [pending, startSubmit] = useTransition()

  const selectedLoan =
    loanChoices.find((item) => item.id === loanId) ?? fixedLoan ?? null

  const owedBeforeThis = selectedLoan
    ? entry && entry.loanId === selectedLoan.id
      ? roundMoney(selectedLoan.outstanding + entry.principalAmount)
      : selectedLoan.outstanding
    : 0

  const emiSuggestion = useMemo(
    () =>
      selectedLoan
        ? estimatedEmiSplit({
            principal: selectedLoan.principal,
            outstanding: owedBeforeThis,
            interestRate: selectedLoan.interestRate,
            termMonths: selectedLoan.termMonths,
          })
        : null,
    [owedBeforeThis, selectedLoan],
  )

  const principalCheck = parseNonNegativeAmount(principalAmount, "principal")
  const interestCheck = parseNonNegativeAmount(interestAmount, "interest")
  const pVal = principalCheck.value ?? 0
  const iVal = interestCheck.value ?? 0
  const totalOutflow = roundMoney(pVal + iVal)
  const remainingAfter = roundMoney(Math.max(0, owedBeforeThis - pVal))
  const willSettleFull =
    selectedLoan !== null &&
    moneyCents(owedBeforeThis) > 0 &&
    moneyCents(pVal) === moneyCents(owedBeforeThis)

  const hasAccounts =
    bankAccounts.some((account) => account.isActive) || Boolean(bankAccountId)

  const loanItems = loanChoices.map((loan) => ({
    value: loan.id,
    label: `${loan.lenderName} (${formatMoney(loan.outstanding)} owed)`,
  }))

  const startDate = selectedLoan?.startDate ?? ""

  const dateClientError = (() => {
    if (!attempted && !(startDate && isIsoDate(entryDate) && isIsoBefore(entryDate, startDate))) {
      return null
    }
    if (!isIsoDate(entryDate)) return "Enter a date."
    if (isFutureIsoDate(entryDate)) return "Entry date can't be in the future."
    if (startDate && isIsoBefore(entryDate, startDate)) {
      return ENTRY_BEFORE_START_MESSAGE
    }
    return null
  })()
  const dateError = serverErrors.entryDate ?? dateClientError

  const principalClientError = (() => {
    if (!attempted) return null
    if (principalCheck.error) return principalCheck.error
    if (!interestCheck.error && totalOutflow <= 0) {
      return "Enter a principal or interest amount greater than 0."
    }
    if (totalOutflow > MAX_AMOUNT) {
      return "Total repayment cannot exceed ৳99,99,99,999.99."
    }
    if (selectedLoan && moneyCents(pVal) > moneyCents(owedBeforeThis)) {
      return "That repays more principal than is still owed."
    }
    return null
  })()
  const principalError = serverErrors.principalAmount ?? principalClientError

  const interestError =
    serverErrors.interestAmount ?? (attempted ? interestCheck.error : null)

  function handleOpenChange(nextOpen: boolean) {
    if (!nextOpen && pending) return
    onOpenChange(nextOpen)
  }

  function handleLoanSwitch(nextLoanId: string | null) {
    if (!nextLoanId) return
    setLoanId(nextLoanId)
    setServerErrors({})
    setFormError(null)
  }

  function handleSettleFull() {
    if (owedBeforeThis <= 0) return
    setPrincipalAmount(String(owedBeforeThis))
    setServerErrors((prev) => ({ ...prev, principalAmount: undefined }))
  }

  function handleFillEstimatedEmi() {
    if (!emiSuggestion) return
    setPrincipalAmount(String(emiSuggestion.principal))
    setInterestAmount(String(emiSuggestion.interest))
    setServerErrors((prev) => ({
      ...prev,
      principalAmount: undefined,
      interestAmount: undefined,
    }))
  }

  function handleSubmit() {
    setAttempted(true)
    setServerErrors({})
    setFormError(null)

    if (
      !selectedLoan ||
      !isIsoDate(entryDate) ||
      isFutureIsoDate(entryDate) ||
      (startDate && isIsoBefore(entryDate, startDate)) ||
      Boolean(principalCheck.error) ||
      Boolean(interestCheck.error) ||
      totalOutflow <= 0 ||
      totalOutflow > MAX_AMOUNT ||
      moneyCents(pVal) > moneyCents(owedBeforeThis)
    ) {
      if (!selectedLoan) {
        setServerErrors({ loanId: "Choose an active loan." })
      }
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
      loanId: selectedLoan.id,
      entryDate,
      principalAmount: principalAmount.trim() || "0",
      interestAmount: interestAmount.trim() || "0",
      bankAccountId,
      newAccountName: hasAccounts ? "" : accountName.trim(),
      newBankName: hasAccounts ? "" : bankName.trim(),
      paymentMethod: paymentMethod.trim(),
      notes: notes.trim(),
    }

    startSubmit(async () => {
      try {
        const result = entryId
          ? await updateLoanRepayment(entryId, { ...payload, version })
          : await addLoanRepayment(payload)

        if (result.fieldErrors) setServerErrors(result.fieldErrors)
        if (result.error) setFormError(result.error)
        if (result.fieldErrors || result.error) return

        savedToast()
        onOpenChange(false)
        if (result.settledLoan && onSettled) {
          onSettled(result.settledLoan)
        }
      } catch {
        setFormError("Could not save this repayment.")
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
            {entryId ? "Edit Repayment" : "Record Repayment"}
          </DialogTitle>
        </DialogHeader>
        <DialogBody className="flex flex-col gap-4">
          {entry ? (
            <p className="text-label text-muted-foreground">
              {entry.createdByName} · {formatRecordedAt(entry.createdAt)}
            </p>
          ) : null}

          {selectedLoan ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="pointer-coarse:h-11"
                disabled={pending || owedBeforeThis <= 0}
                onClick={handleSettleFull}
              >
                Settle in full ({formatMoney(owedBeforeThis)})
              </Button>
              {emiSuggestion ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="pointer-coarse:h-11"
                  disabled={pending}
                  onClick={handleFillEstimatedEmi}
                >
                  Fill estimated EMI split
                </Button>
              ) : null}
            </div>
          ) : null}

          <FieldGroup layout="inset">
            <Field data-invalid={Boolean(serverErrors.loanId) || undefined}>
              <FieldLabel htmlFor="repayment-loan">Loan</FieldLabel>
              <Select
                items={loanItems}
                value={selectedLoan?.id ?? null}
                disabled={pending || Boolean(entryId) || Boolean(fixedLoan)}
                onValueChange={handleLoanSwitch}
              >
                <SelectTrigger
                  id="repayment-loan"
                  className="w-full"
                  aria-invalid={Boolean(serverErrors.loanId)}
                >
                  <SelectValue placeholder="Choose an active loan" />
                </SelectTrigger>
                <SelectContent align="start">
                  {loanItems.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {serverErrors.loanId ? (
                <FieldError>{serverErrors.loanId}</FieldError>
              ) : null}
            </Field>

            <Field span="half" data-invalid={Boolean(principalError) || undefined}>
              <FieldLabel htmlFor="repayment-principal">Principal</FieldLabel>
              <MoneyInput
                id="repayment-principal"
                enterKeyHint="next"
                value={principalAmount}
                disabled={pending}
                aria-invalid={Boolean(principalError)}
                onValueChange={setPrincipalAmount}
              />
              {principalError ? (
                <FieldError>{principalError}</FieldError>
              ) : null}
            </Field>

            <Field span="half" data-invalid={Boolean(interestError) || undefined}>
              <FieldLabel htmlFor="repayment-interest">
                Interest (Optional)
              </FieldLabel>
              <MoneyInput
                id="repayment-interest"
                enterKeyHint="next"
                value={interestAmount}
                disabled={pending}
                aria-invalid={Boolean(interestError)}
                onValueChange={setInterestAmount}
              />
              {interestError ? <FieldError>{interestError}</FieldError> : null}
            </Field>

            <Field data-invalid={Boolean(dateError) || undefined}>
              <FieldLabel htmlFor="repayment-date">Date</FieldLabel>
              <Input
                id="repayment-date"
                type="date"
                min={startDate || undefined}
                max={today}
                value={entryDate}
                disabled={pending}
                aria-invalid={Boolean(dateError)}
                onChange={(event) => setEntryDate(event.target.value)}
              />
              {dateError ? <FieldError>{dateError}</FieldError> : null}
              {startDate ? (
                <FieldDescription>
                  From {formatIsoDate(startDate)} to {formatIsoDate(today)}.
                </FieldDescription>
              ) : null}
            </Field>

            <div className="px-4 py-2.5 md:col-span-2 md:p-0">
              <BankAccountField
                idPrefix="repayment"
                label="From Bank Account"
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
              <FieldLabel htmlFor="repayment-method">
                Payment Method (Optional)
              </FieldLabel>
              <NameCombobox
                id="repayment-method"
                value={paymentMethod}
                names={paymentMethods}
                disabled={pending}
                placeholder="Search Payment Methods"
                onValueChange={setPaymentMethod}
              />
            </Field>

            <Field data-invalid={Boolean(serverErrors.notes) || undefined}>
              <FieldLabel htmlFor="repayment-notes">Notes</FieldLabel>
              <Textarea
                id="repayment-notes"
                maxLength={1000}
                value={notes}
                disabled={pending}
                placeholder="Installment or reference notes"
                onChange={(event) => setNotes(event.target.value)}
              />
              {serverErrors.notes ? (
                <FieldError>{serverErrors.notes}</FieldError>
              ) : null}
            </Field>
          </FieldGroup>

          <div
            aria-label="Posting preview"
            className="grid grid-cols-2 gap-x-4 gap-y-2 rounded-2xl border border-border bg-fill/60 p-3.5 text-label"
          >
            <div className="flex flex-col">
              <span className="text-caption text-muted-foreground">
                Bank outflow (one line)
              </span>
              <span className="min-w-0 truncate font-semibold text-destructive tabular-nums">
                −<Money value={totalOutflow} />
              </span>
            </div>
            <div className="flex flex-col">
              <span className="text-caption text-muted-foreground">
                Lowers Loans Payable
              </span>
              <span className="min-w-0 truncate font-semibold tabular-nums">
                <Money value={pVal} />
              </span>
            </div>
            <div className="flex flex-col">
              <span className="text-caption text-muted-foreground">
                Finance Cost expense
              </span>
              <span className="min-w-0 truncate font-semibold tabular-nums">
                <Money value={iVal} />
              </span>
            </div>
            <div className="flex flex-col">
              <span className="text-caption text-muted-foreground">
                Outstanding after
              </span>
              <span className="min-w-0 truncate font-semibold tabular-nums">
                <Money value={remainingAfter} />
                {willSettleFull ? (
                  <span className="ml-1.5 text-caption text-success">
                    · will close
                  </span>
                ) : null}
              </span>
            </div>
          </div>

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
                : "Save Repayment"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
