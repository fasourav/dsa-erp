"use client"

import { useRecordVersion } from "@/lib/use-record-version"
import { savedToast } from "@/lib/saved"
import { useState, useTransition } from "react"

import {
  addAsset,
  updateAsset,
  type AssetFieldErrors,
} from "@/app/(app)/assets/actions"
import { MoneyInput } from "@/components/money-input"
import { RecordAttachments } from "@/components/record-attachments"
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
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import type { AssetCategoryOption, AssetRow } from "@/lib/assets"

export function AssetFormDialog({
  open,
  onOpenChange,
  asset,
  categories,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  asset: AssetRow | null
  categories: readonly AssetCategoryOption[]
}) {
  const assetId = asset?.id ?? null
  const version = useRecordVersion("assets", assetId, open)
  const [name, setName] = useState(asset?.name ?? "")
  const [categoryId, setCategoryId] = useState(asset?.categoryId ?? "")
  const [purchaseDate, setPurchaseDate] = useState(asset?.purchaseDate ?? "")
  const [quantity, setQuantity] = useState(
    asset ? String(asset.quantity) : "1",
  )
  const [unitCost, setUnitCost] = useState(
    asset ? String(asset.unitCost) : "",
  )
  const [noDepreciation, setNoDepreciation] = useState(
    asset ? asset.lifespanYears === 0 : false,
  )
  const [lifespanYears, setLifespanYears] = useState(
    asset && asset.lifespanYears > 0 ? String(asset.lifespanYears) : "",
  )
  const [notes, setNotes] = useState(asset?.notes ?? "")

  const [attempted, setAttempted] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<AssetFieldErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [pending, startSubmit] = useTransition()

  const nameError =
    attempted && !name.trim() ? "Enter an asset name." : fieldErrors.name
  const dateError =
    attempted && !purchaseDate.trim()
      ? "Enter a purchase date."
      : fieldErrors.purchaseDate

  const categoryItems = [
    { value: "none", label: "None" },
    ...categories.map((category) => ({
      value: category.id,
      label: category.name,
    })),
  ]

  function handleOpenChange(nextOpen: boolean) {
    if (!nextOpen && pending) return
    onOpenChange(nextOpen)
  }

  function handleSubmit() {
    setAttempted(true)
    setFormError(null)
    setFieldErrors({})

    if (!name.trim() || !purchaseDate.trim()) return

    const input = {
      name: name.trim(),
      categoryId: categoryId.trim(),
      purchaseDate: purchaseDate.trim(),
      quantity,
      unitCost,
      lifespanYears,
      noDepreciation,
      notes: notes.trim(),
    }

    startSubmit(async () => {
      try {
        const result = assetId
          ? await updateAsset(assetId, { ...input, version })
          : await addAsset(input)

        if (result.fieldErrors) {
          setFieldErrors(result.fieldErrors)
          return
        }
        if (result.error) {
          setFormError(result.error)
          return
        }
        savedToast()
        onOpenChange(false)
      } catch {
        setFormError("Could not save this asset.")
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
          <DialogTitle>{assetId ? "Edit Asset" : "Add New Asset"}</DialogTitle>
        </DialogHeader>
        <DialogBody className="flex flex-col gap-4">
          {assetId ? <RecordAttachments parentType="asset" parentId={assetId} /> : null}
          <FieldGroup layout="inset">
            <Field data-invalid={Boolean(nameError) || undefined}>
              <FieldLabel htmlFor="asset-name">Name</FieldLabel>
              <Input
                id="asset-name"
                maxLength={120}
                value={name}
                autoComplete="off"
                autoCapitalize="words"
                enterKeyHint="next"
                disabled={pending}
                aria-invalid={Boolean(nameError)}
                onChange={(event) => setName(event.target.value)}
              />
              {nameError ? <FieldError>{nameError}</FieldError> : null}
            </Field>
            <Field span="half" data-invalid={Boolean(fieldErrors.categoryId) || undefined}>
              <FieldLabel htmlFor="asset-category">Category</FieldLabel>
              <Select
                items={categoryItems}
                value={categoryId || "none"}
                onValueChange={(value) => {
                  setCategoryId(!value || value === "none" ? "" : value)
                }}
              >
                <SelectTrigger
                  id="asset-category"
                  className="w-full"
                  disabled={pending}
                  aria-invalid={Boolean(fieldErrors.categoryId)}
                >
                  <SelectValue placeholder="Choose a category" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">None</SelectItem>
                  {categories.map((category) => (
                    <SelectItem key={category.id} value={category.id}>
                      {category.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {fieldErrors.categoryId ? <FieldError>{fieldErrors.categoryId}</FieldError> : null}
            </Field>
            <Field span="half" data-invalid={Boolean(dateError) || undefined}>
              <FieldLabel htmlFor="asset-date">Purchase Date</FieldLabel>
              <Input
                id="asset-date"
                type="date"
                enterKeyHint="next"
                value={purchaseDate}
                disabled={pending}
                aria-invalid={Boolean(dateError)}
                onChange={(event) => setPurchaseDate(event.target.value)}
              />
              {dateError ? <FieldError>{dateError}</FieldError> : null}
            </Field>
            <Field span="half" data-invalid={Boolean(fieldErrors.quantity) || undefined}>
              <FieldLabel htmlFor="asset-qty">Quantity</FieldLabel>
              <Input
                id="asset-qty"
                type="number"
                inputMode="numeric"
                min="1"
                enterKeyHint="next"
                autoComplete="off"
                value={quantity}
                disabled={pending}
                aria-invalid={Boolean(fieldErrors.quantity)}
                onChange={(event) => setQuantity(event.target.value)}
              />
              {fieldErrors.quantity ? <FieldError>{fieldErrors.quantity}</FieldError> : null}
            </Field>
            <Field span="half" data-invalid={Boolean(fieldErrors.unitCost) || undefined}>
              <FieldLabel htmlFor="asset-cost">Unit Cost</FieldLabel>
              <MoneyInput
                id="asset-cost"
                enterKeyHint="next"
                value={unitCost}
                disabled={pending}
                aria-invalid={Boolean(fieldErrors.unitCost)}
                onValueChange={setUnitCost}
              />
              {fieldErrors.unitCost ? <FieldError>{fieldErrors.unitCost}</FieldError> : null}
            </Field>
            <Field
              span="half"
              data-invalid={(!noDepreciation && Boolean(fieldErrors.lifespanYears)) || undefined}
            >
              <FieldLabel htmlFor="asset-lifespan">Lifespan (Years)</FieldLabel>
              <Input
                id="asset-lifespan"
                type="number"
                inputMode="numeric"
                min="1"
                enterKeyHint="next"
                autoComplete="off"
                value={lifespanYears}
                disabled={pending || noDepreciation}
                aria-invalid={!noDepreciation && Boolean(fieldErrors.lifespanYears)}
                onChange={(event) => setLifespanYears(event.target.value)}
              />
              {noDepreciation ? (
                <FieldDescription>Value stays the same.</FieldDescription>
              ) : fieldErrors.lifespanYears ? (
                <FieldError>{fieldErrors.lifespanYears}</FieldError>
              ) : null}
            </Field>
            <Field span="half" className="md:justify-start">
              <span
                aria-hidden="true"
                className="hidden text-label font-semibold select-none md:invisible md:block"
              >
                Depreciation
              </span>
              <label
                htmlFor="asset-no-depreciation"
                className="flex min-h-11 cursor-pointer items-center gap-2.5 text-base select-none md:min-h-10.5 md:text-sm"
              >
                <Checkbox
                  id="asset-no-depreciation"
                  checked={noDepreciation}
                  disabled={pending}
                  onCheckedChange={(checked) => {
                    const next = Boolean(checked)
                    setNoDepreciation(next)
                    if (next) {
                      setFieldErrors((prev) =>
                        prev.lifespanYears ? { ...prev, lifespanYears: undefined } : prev,
                      )
                    }
                  }}
                />
                No depreciation
              </label>
            </Field>
            <Field>
              <FieldLabel htmlFor="asset-notes">Notes</FieldLabel>
              <Textarea
                maxLength={1000}
                id="asset-notes"
                value={notes}
                disabled={pending}
                onChange={(event) => setNotes(event.target.value)}
              />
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
            {pending ? "Saving…" : assetId ? "Save Changes" : "Save Asset"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
