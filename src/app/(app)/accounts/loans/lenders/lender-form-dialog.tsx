"use client"

import { useState, useTransition } from "react"

import {
  addLender,
  updateLender,
  type LenderFormFieldErrors,
} from "@/app/(app)/accounts/loans/lenders/actions"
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
  loanTypeLabel,
  loanTypes,
  normalizeLenderName,
  type LenderRow,
  type LoanType,
} from "@/lib/loans"
import { formatRecordedAt } from "@/lib/recorded-at"
import { savedToast } from "@/lib/saved"
import { useRecordVersion } from "@/lib/use-record-version"

const typeItems = loanTypes.map((value) => ({
  value,
  label: loanTypeLabel(value),
}))

const statusItems = [
  { value: "active", label: "Active" },
  { value: "inactive", label: "Inactive" },
]

export function LenderFormDialog({
  open,
  onOpenChange,
  lender,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  lender: LenderRow | null
}) {
  const lenderId = lender?.id ?? null
  const version = useRecordVersion("lenders", lenderId, open)

  const [name, setName] = useState(lender?.name ?? "")
  const [lenderType, setLenderType] = useState<LoanType>(
    lender?.lenderType ?? "bank",
  )
  const [contactPerson, setContactPerson] = useState(
    lender?.contactPerson ?? "",
  )
  const [phone, setPhone] = useState(lender?.phone ?? "")
  const [notes, setNotes] = useState(lender?.notes ?? "")
  const [isActive, setIsActive] = useState(lender?.isActive ?? true)
  const [attempted, setAttempted] = useState(false)
  const [serverErrors, setServerErrors] = useState<LenderFormFieldErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [pending, startSubmit] = useTransition()

  const normalizedName = normalizeLenderName(name)
  const nameClientError = (() => {
    if (!attempted) return null
    if (!normalizedName) return "Enter the lender's name."
    if (normalizedName.length > 120) {
      return "Keep the lender name to 120 characters or fewer."
    }
    return null
  })()
  const nameError = serverErrors.name ?? nameClientError

  const contactError =
    serverErrors.contactPerson ??
    (attempted && contactPerson.trim().length > 120
      ? "Keep the contact person to 120 characters or fewer."
      : null)
  const phoneError =
    serverErrors.phone ??
    (attempted && phone.trim().length > 40
      ? "Keep the phone number to 40 characters or fewer."
      : null)
  const notesError =
    serverErrors.notes ??
    (attempted && notes.trim().length > 1000
      ? "Keep notes to 1,000 characters or fewer."
      : null)

  function handleOpenChange(nextOpen: boolean) {
    if (!nextOpen && pending) return
    onOpenChange(nextOpen)
  }

  function handleSubmit() {
    setAttempted(true)
    setServerErrors({})
    setFormError(null)

    if (
      !normalizedName ||
      normalizedName.length > 120 ||
      contactPerson.trim().length > 120 ||
      phone.trim().length > 40 ||
      notes.trim().length > 1000
    ) {
      return
    }

    const payload = {
      name: normalizedName,
      lenderType,
      contactPerson: contactPerson.trim(),
      phone: phone.trim(),
      notes: notes.trim(),
    }

    startSubmit(async () => {
      try {
        const result = lenderId
          ? await updateLender(lenderId, { ...payload, isActive, version })
          : await addLender(payload)

        if (result.fieldErrors) {
          setServerErrors(result.fieldErrors)
        }
        if (result.error) {
          setFormError(result.error)
        }
        if (result.fieldErrors || result.error) return

        savedToast()
        onOpenChange(false)
      } catch {
        setFormError("Could not save this lender.")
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
          <DialogTitle>{lenderId ? "Edit Lender" : "Add Lender"}</DialogTitle>
        </DialogHeader>
        <DialogBody className="flex flex-col gap-4">
          {lender ? (
            <p className="text-label text-muted-foreground">
              {lender.createdByName} · {formatRecordedAt(lender.createdAt)}
            </p>
          ) : null}
          <FieldGroup layout="inset">
            <Field data-invalid={Boolean(nameError) || undefined}>
              <FieldLabel htmlFor="lender-name">Lender Name</FieldLabel>
              <Input
                id="lender-name"
                maxLength={120}
                enterKeyHint="next"
                value={name}
                disabled={pending}
                placeholder="e.g. BRAC Bank PLC or Saifur Rahman Jony"
                aria-invalid={Boolean(nameError)}
                onChange={(event) => setName(event.target.value)}
              />
              {nameError ? <FieldError>{nameError}</FieldError> : null}
            </Field>
            <Field
              span={lenderId ? "half" : "full"}
              data-invalid={Boolean(serverErrors.lenderType) || undefined}
            >
              <FieldLabel htmlFor="lender-type">Lender Type</FieldLabel>
              <Select
                items={typeItems}
                value={lenderType}
                disabled={pending}
                onValueChange={(value) => {
                  if (
                    value &&
                    (value === "bank" ||
                      value === "personal" ||
                      value === "director")
                  ) {
                    setLenderType(value)
                  }
                }}
              >
                <SelectTrigger id="lender-type" className="w-full">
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
              {serverErrors.lenderType ? (
                <FieldError>{serverErrors.lenderType}</FieldError>
              ) : null}
            </Field>
            {lenderId ? (
              <Field span="half">
                <FieldLabel htmlFor="lender-status">Status</FieldLabel>
                <Select
                  items={statusItems}
                  value={isActive ? "active" : "inactive"}
                  disabled={pending}
                  onValueChange={(value) => {
                    if (value === "active" || value === "inactive") {
                      setIsActive(value === "active")
                    }
                  }}
                >
                  <SelectTrigger id="lender-status" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent align="start">
                    {statusItems.map((item) => (
                      <SelectItem key={item.value} value={item.value}>
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            ) : null}
            {lender && lender.loanCount > 0 ? (
              <div className="px-4 py-2 md:col-span-2 md:p-0">
                <FieldDescription>
                  Changing the name or type updates all of this lender&apos;s
                  loans and their bank notes.
                </FieldDescription>
              </div>
            ) : null}
            <Field
              span="half"
              data-invalid={Boolean(contactError) || undefined}
            >
              <FieldLabel htmlFor="lender-contact-person">
                Contact Person (Optional)
              </FieldLabel>
              <Input
                id="lender-contact-person"
                maxLength={120}
                enterKeyHint="next"
                value={contactPerson}
                disabled={pending}
                placeholder="Relationship manager or contact"
                aria-invalid={Boolean(contactError)}
                onChange={(event) => setContactPerson(event.target.value)}
              />
              {contactError ? <FieldError>{contactError}</FieldError> : null}
            </Field>
            <Field span="half" data-invalid={Boolean(phoneError) || undefined}>
              <FieldLabel htmlFor="lender-phone">Phone (Optional)</FieldLabel>
              <Input
                id="lender-phone"
                type="tel"
                maxLength={40}
                enterKeyHint="next"
                value={phone}
                disabled={pending}
                placeholder="e.g. 01700-000000"
                aria-invalid={Boolean(phoneError)}
                onChange={(event) => setPhone(event.target.value)}
              />
              {phoneError ? <FieldError>{phoneError}</FieldError> : null}
            </Field>
            <Field data-invalid={Boolean(notesError) || undefined}>
              <FieldLabel htmlFor="lender-notes">Notes (Optional)</FieldLabel>
              <Textarea
                id="lender-notes"
                maxLength={1000}
                value={notes}
                disabled={pending}
                placeholder="Branch, account details, or terms"
                aria-invalid={Boolean(notesError)}
                onChange={(event) => setNotes(event.target.value)}
              />
              {notesError ? <FieldError>{notesError}</FieldError> : null}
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
            {pending ? "Saving…" : lenderId ? "Save Changes" : "Save Lender"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
