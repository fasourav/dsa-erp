"use client"

import { useMemo, useState, useTransition } from "react"

import {
  addLoan,
  updateLoan,
  type LoanFormFieldErrors,
} from "@/app/(app)/accounts/loans/actions"
import { BankAccountField } from "@/components/bank-account-field"
import { MoneyInput } from "@/components/money-input"
import { NameCombobox } from "@/components/name-combobox"
import { RecordPicker, type PickerOption } from "@/components/record-picker"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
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
import { formatIsoDate } from "@/lib/format"
import {
  capStartDateMax,
  lenderNameKey,
  loanTypeLabel,
  loanTypes,
  normalizeLenderName,
  parseInterestRate,
  parseTermMonths,
  START_AFTER_ENTRY_MESSAGE,
  type LenderOption,
  type LoanRow,
  type LoanType,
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

const typeItems = loanTypes.map((value) => ({
  value,
  label: loanTypeLabel(value),
}))

export function LoanFormDialog({
  open,
  onOpenChange,
  loan,
  lenders,
  defaultLenderId,
  bankAccounts,
  paymentMethods,
  onCreated,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  loan: LoanRow | null
  lenders: readonly LenderOption[]
  defaultLenderId?: string
  bankAccounts: readonly BankAccountChoice[]
  paymentMethods: readonly string[]
  onCreated?: (loanId: string) => void
}) {
  const loanId = loan?.id ?? null
  const version = useRecordVersion("loans", loanId, open)
  const today = todayIsoDate()
  const maxStartDate =
    loan && loan.entryCount > 0 && loan.earliestEntryDate
      ? capStartDateMax(today, loan.earliestEntryDate)
      : today

  const initialLenderId =
    loan?.lenderId ??
    (defaultLenderId &&
    lenders.some((item) => item.id === defaultLenderId && item.isActive)
      ? defaultLenderId
      : "")

  const [lenderId, setLenderId] = useState(initialLenderId)
  const [addingNewLender, setAddingNewLender] = useState(false)
  const [newLenderName, setNewLenderName] = useState("")
  const [newLenderType, setNewLenderType] = useState<LoanType>("bank")
  const [reference, setReference] = useState(loan?.reference ?? "")
  const [principal, setPrincipal] = useState(loan ? String(loan.principal) : "")
  const [startDate, setStartDate] = useState(loan?.startDate || today)
  const [interestRate, setInterestRate] = useState(
    loan && loan.interestRate !== null ? String(loan.interestRate) : "",
  )
  const [termMonths, setTermMonths] = useState(
    loan && loan.termMonths !== null ? String(loan.termMonths) : "",
  )
  const [notes, setNotes] = useState(loan?.notes ?? "")
  const [receivedNow, setReceivedNow] = useState(true)
  const [bankAccountId, setBankAccountId] = useState(
    defaultBankAccountId(bankAccounts, ""),
  )
  const [accountName, setAccountName] = useState("Operating account")
  const [bankName, setBankName] = useState("")
  const [paymentMethod, setPaymentMethod] = useState("")
  const [attempted, setAttempted] = useState(false)
  const [serverErrors, setServerErrors] = useState<LoanFormFieldErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [pending, startSubmit] = useTransition()

  const lenderItems = useMemo<PickerOption[]>(() => {
    const allowed = lenders.filter(
      (item) => item.isActive || (loan !== null && item.id === loan.lenderId),
    )
    return allowed.map((item) => ({
      value: item.id,
      label: item.isActive ? item.name : `${item.name} (Inactive)`,
      hint: loanTypeLabel(item.lenderType),
    }))
  }, [lenders, loan])

  const selectedLender = useMemo(() => {
    if (!lenderId) return null
    const found = lenders.find((item) => item.id === lenderId)
    if (found) return found
    if (loan && loan.lenderId === lenderId) {
      return {
        id: loan.lenderId,
        name: loan.lenderName,
        lenderType: loan.loanType,
        isActive: false,
      }
    }
    return null
  }, [lenderId, lenders, loan])

  const matchingExistingLender = useMemo(() => {
    const key = lenderNameKey(newLenderName)
    if (!key) return null
    return lenders.find((item) => lenderNameKey(item.name) === key) ?? null
  }, [lenders, newLenderName])

  const parsedPrincipal = parseProjectValue(principal)
  const rateCheck = parseInterestRate(interestRate)
  const termCheck = parseTermMonths(termMonths)
  const hasAccounts =
    bankAccounts.some((account) => account.isActive) || Boolean(bankAccountId)

  const lenderIdError =
    serverErrors.lenderId ??
    (!addingNewLender && attempted && !lenderId ? "Choose a lender." : null)

  const newLenderNameClientError = (() => {
    if (!addingNewLender) return null
    const normalized = normalizeLenderName(newLenderName)
    if (!normalized) {
      return attempted ? "Enter the lender's name." : null
    }
    if (normalized.length > 120) {
      return "Keep the lender name to 120 characters or fewer."
    }
    if (matchingExistingLender) {
      return matchingExistingLender.isActive
        ? "That lender already exists. Choose it from the list."
        : "That lender already exists. Choose it from the list. It is set to Inactive; reactivate it in Lenders."
    }
    return null
  })()
  const newLenderNameError =
    serverErrors.newLenderName ?? newLenderNameClientError
  const newLenderTypeError = serverErrors.newLenderType ?? null

  const principalClientError = (() => {
    if (!attempted) return null
    const why = amountError(principal, "principal")
    if (why) return why
    if (parsedPrincipal === null || parsedPrincipal <= 0) {
      return principal.trim()
        ? "Enter a principal greater than 0."
        : "Enter the principal amount."
    }
    if (loan && moneyCents(parsedPrincipal) < moneyCents(loan.disbursed)) {
      return "Principal cannot be less than the amount already received."
    }
    return null
  })()
  const principalError = serverErrors.principal ?? principalClientError

  const startDateClientError = (() => {
    if (!attempted) return null
    if (!isIsoDate(startDate)) return "Enter a start date."
    if (isFutureIsoDate(startDate)) return "Start date can't be in the future."
    if (
      loan &&
      loan.entryCount > 0 &&
      loan.earliestEntryDate &&
      startDate > loan.earliestEntryDate
    ) {
      return START_AFTER_ENTRY_MESSAGE
    }
    return null
  })()
  const startDateError = serverErrors.startDate ?? startDateClientError

  const rateError =
    serverErrors.interestRate ?? (attempted ? rateCheck.error : null)
  const termError =
    serverErrors.termMonths ?? (attempted ? termCheck.error : null)

  function handleOpenChange(nextOpen: boolean) {
    if (!nextOpen && pending) return
    onOpenChange(nextOpen)
  }

  function switchToAddNewLender() {
    setAddingNewLender(true)
    setServerErrors((prev) => ({
      ...prev,
      lenderId: undefined,
      newLenderName: undefined,
      newLenderType: undefined,
    }))
  }

  function switchToExistingLender() {
    setAddingNewLender(false)
    setServerErrors((prev) => ({
      ...prev,
      lenderId: undefined,
      newLenderName: undefined,
      newLenderType: undefined,
    }))
  }

  function handleSubmit() {
    setAttempted(true)
    setServerErrors({})
    setFormError(null)

    const normalizedNewLender = normalizeLenderName(newLenderName)
    const lenderInvalid = addingNewLender
      ? !normalizedNewLender ||
        normalizedNewLender.length > 120 ||
        Boolean(matchingExistingLender)
      : !lenderId

    if (
      lenderInvalid ||
      parsedPrincipal === null ||
      parsedPrincipal <= 0 ||
      Boolean(amountError(principal, "principal")) ||
      (loan && moneyCents(parsedPrincipal) < moneyCents(loan.disbursed)) ||
      !isIsoDate(startDate) ||
      isFutureIsoDate(startDate) ||
      Boolean(
        loan &&
          loan.entryCount > 0 &&
          loan.earliestEntryDate &&
          startDate > loan.earliestEntryDate,
      ) ||
      Boolean(rateCheck.error) ||
      Boolean(termCheck.error)
    ) {
      return
    }

    if (!loanId && receivedNow) {
      if (hasAccounts && !bankAccountId) {
        setServerErrors({ bankAccountId: "Choose a bank account." })
        return
      }
      if (!hasAccounts && !accountName.trim()) {
        setServerErrors({ bankAccountId: "Enter an account name." })
        return
      }
    }

    const commonPayload = {
      reference: reference.trim(),
      principal: principal.trim(),
      startDate,
      interestRate: interestRate.trim(),
      termMonths: termMonths.trim(),
      notes: notes.trim(),
      receivedNow: !loanId && receivedNow,
      bankAccountId: !loanId && receivedNow ? bankAccountId : "",
      newAccountName:
        !loanId && receivedNow && !hasAccounts ? accountName.trim() : "",
      newBankName:
        !loanId && receivedNow && !hasAccounts ? bankName.trim() : "",
      paymentMethod: !loanId && receivedNow ? paymentMethod.trim() : "",
    }

    const payload = addingNewLender
      ? {
          ...commonPayload,
          lenderId: "",
          newLender: {
            name: normalizedNewLender,
            lenderType: newLenderType,
          },
        }
      : {
          ...commonPayload,
          lenderId,
        }

    startSubmit(async () => {
      try {
        const result = loanId
          ? await updateLoan(loanId, { ...payload, version })
          : await addLoan(payload)

        if (result.fieldErrors) {
          setServerErrors(result.fieldErrors)
        }
        if (result.error) {
          setFormError(result.error)
        }
        if (result.fieldErrors || result.error) return

        savedToast()
        onOpenChange(false)
        if (!loanId && result.loanId && onCreated) {
          onCreated(result.loanId)
        }
      } catch {
        setFormError("Could not save this loan.")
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
          <DialogTitle>{loanId ? "Edit Loan" : "Add Loan"}</DialogTitle>
        </DialogHeader>
        <DialogBody className="flex flex-col gap-4">
          {loan ? (
            <p className="text-label text-muted-foreground">
              {loan.createdByName} · {formatRecordedAt(loan.createdAt)}
            </p>
          ) : null}
          <FieldGroup layout="inset">
            {!addingNewLender ? (
              <Field data-invalid={Boolean(lenderIdError) || undefined}>
                <FieldLabel htmlFor="loan-lender">Lender</FieldLabel>
                <RecordPicker
                  id="loan-lender"
                  value={lenderId}
                  onValueChange={setLenderId}
                  options={lenderItems}
                  placeholder="Choose a lender"
                  searchPlaceholder="Search lenders"
                  emptyText="No lenders yet. Add one below."
                  fallbackLabel={
                    loan ? `${loan.lenderName} (Inactive)` : "Saved lender"
                  }
                  disabled={pending}
                  invalid={Boolean(lenderIdError)}
                />
                {lenderIdError ? (
                  <FieldError>{lenderIdError}</FieldError>
                ) : null}
                {selectedLender ? (
                  <FieldDescription>
                    Type: {loanTypeLabel(selectedLender.lenderType)}
                  </FieldDescription>
                ) : null}
                <div className="flex items-center">
                  <Button
                    type="button"
                    variant="link"
                    size="sm"
                    disabled={pending}
                    className="h-auto px-0 pointer-coarse:h-11"
                    onClick={switchToAddNewLender}
                  >
                    Add New Lender
                  </Button>
                </div>
              </Field>
            ) : (
              <>
                <Field
                  span="half"
                  data-invalid={Boolean(newLenderNameError) || undefined}
                >
                  <FieldLabel htmlFor="loan-new-lender-name">
                    Lender Name
                  </FieldLabel>
                  <Input
                    id="loan-new-lender-name"
                    maxLength={120}
                    enterKeyHint="next"
                    value={newLenderName}
                    disabled={pending}
                    placeholder="e.g. BRAC Bank PLC or Saifur Rahman Jony"
                    aria-invalid={Boolean(newLenderNameError)}
                    onChange={(event) => setNewLenderName(event.target.value)}
                  />
                  {newLenderNameError ? (
                    <FieldError>{newLenderNameError}</FieldError>
                  ) : null}
                </Field>
                <Field
                  span="half"
                  data-invalid={Boolean(newLenderTypeError) || undefined}
                >
                  <FieldLabel htmlFor="loan-new-lender-type">
                    Lender Type
                  </FieldLabel>
                  <Select
                    items={typeItems}
                    value={newLenderType}
                    disabled={pending}
                    onValueChange={(value) => {
                      if (
                        value &&
                        (value === "bank" ||
                          value === "personal" ||
                          value === "director")
                      ) {
                        setNewLenderType(value)
                      }
                    }}
                  >
                    <SelectTrigger id="loan-new-lender-type" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent align="start">
                      {typeItems.map((item) => (
                        <SelectItem key={item.value} value={item.value}>
                          {item.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {newLenderTypeError ? (
                    <FieldError>{newLenderTypeError}</FieldError>
                  ) : null}
                </Field>
                <div className="flex items-center px-4 py-2 md:col-span-2 md:p-0">
                  <Button
                    type="button"
                    variant="link"
                    size="sm"
                    disabled={pending}
                    className="h-auto px-0 pointer-coarse:h-11"
                    onClick={switchToExistingLender}
                  >
                    Choose Existing Lender
                  </Button>
                </div>
              </>
            )}
            <Field
              span="half"
              data-invalid={Boolean(serverErrors.reference) || undefined}
            >
              <FieldLabel htmlFor="loan-reference">
                Reference (Optional)
              </FieldLabel>
              <Input
                id="loan-reference"
                maxLength={80}
                enterKeyHint="next"
                value={reference}
                disabled={pending}
                placeholder="Agreement / A/C no."
                aria-invalid={Boolean(serverErrors.reference)}
                onChange={(event) => setReference(event.target.value)}
              />
              {serverErrors.reference ? (
                <FieldError>{serverErrors.reference}</FieldError>
              ) : null}
            </Field>
            <Field
              span="half"
              data-invalid={Boolean(principalError) || undefined}
            >
              <FieldLabel htmlFor="loan-principal">Principal</FieldLabel>
              <MoneyInput
                id="loan-principal"
                enterKeyHint="next"
                value={principal}
                disabled={pending}
                aria-invalid={Boolean(principalError)}
                onValueChange={setPrincipal}
              />
              {principalError ? <FieldError>{principalError}</FieldError> : null}
            </Field>
            <Field
              span="half"
              data-invalid={Boolean(startDateError) || undefined}
            >
              <FieldLabel htmlFor="loan-start-date">Start Date</FieldLabel>
              <Input
                id="loan-start-date"
                type="date"
                max={maxStartDate}
                value={startDate}
                disabled={pending}
                aria-invalid={Boolean(startDateError)}
                onChange={(event) => setStartDate(event.target.value)}
              />
              {startDateError ? <FieldError>{startDateError}</FieldError> : null}
              {loan && loan.entryCount > 0 && loan.earliestEntryDate ? (
                <FieldDescription>
                  On or before {formatIsoDate(loan.earliestEntryDate)} (earliest entry).
                </FieldDescription>
              ) : null}
            </Field>
            <Field span="half" data-invalid={Boolean(rateError) || undefined}>
              <FieldLabel htmlFor="loan-rate">
                Interest Rate % p.a. (Optional)
              </FieldLabel>
              <Input
                id="loan-rate"
                inputMode="decimal"
                enterKeyHint="next"
                value={interestRate}
                disabled={pending}
                placeholder="0 for interest-free"
                aria-invalid={Boolean(rateError)}
                onChange={(event) => setInterestRate(event.target.value)}
              />
              {rateError ? <FieldError>{rateError}</FieldError> : null}
            </Field>
            <Field span="half" data-invalid={Boolean(termError) || undefined}>
              <FieldLabel htmlFor="loan-term">Term Months (Optional)</FieldLabel>
              <Input
                id="loan-term"
                inputMode="numeric"
                enterKeyHint="next"
                value={termMonths}
                disabled={pending}
                placeholder="e.g. 24"
                aria-invalid={Boolean(termError)}
                onChange={(event) => setTermMonths(event.target.value)}
              />
              {termError ? <FieldError>{termError}</FieldError> : null}
            </Field>
            <Field data-invalid={Boolean(serverErrors.notes) || undefined}>
              <FieldLabel htmlFor="loan-notes">Notes</FieldLabel>
              <Textarea
                id="loan-notes"
                maxLength={1000}
                value={notes}
                disabled={pending}
                placeholder="Terms, collateral, or repayment notes"
                onChange={(event) => setNotes(event.target.value)}
              />
              {serverErrors.notes ? (
                <FieldError>{serverErrors.notes}</FieldError>
              ) : null}
            </Field>
          </FieldGroup>

          {!loanId ? (
            <div className="flex flex-col gap-3 rounded-2xl border border-border bg-fill/60 p-4">
              <label
                htmlFor="loan-received-now"
                className="flex min-h-11 cursor-pointer items-center gap-3 select-none"
              >
                <Checkbox
                  id="loan-received-now"
                  checked={receivedNow}
                  disabled={pending}
                  onCheckedChange={(checked) => setReceivedNow(Boolean(checked))}
                />
                <span className="flex flex-col">
                  <span className="text-ui font-semibold">Received now</span>
                  <span className="text-caption text-muted-foreground">
                    Post the full principal into a bank account on the start date.
                  </span>
                </span>
              </label>

              {receivedNow ? (
                <FieldGroup layout="inset">
                  <div className="px-4 py-2.5 md:col-span-2 md:p-0">
                    <BankAccountField
                      idPrefix="loan-add"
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
                    <FieldLabel htmlFor="loan-add-method">
                      Payment Method (Optional)
                    </FieldLabel>
                    <NameCombobox
                      id="loan-add-method"
                      value={paymentMethod}
                      names={paymentMethods}
                      disabled={pending}
                      placeholder="Search Payment Methods"
                      onValueChange={setPaymentMethod}
                    />
                  </Field>
                </FieldGroup>
              ) : null}
            </div>
          ) : null}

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
            {pending ? "Saving…" : loanId ? "Save Changes" : "Save Loan"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
