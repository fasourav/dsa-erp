"use server"

import { eqVersion, missedUpdateMessage, staleWriteMessage, withVersion } from "@/lib/record-version"
import { revalidatePath } from "next/cache"

import { friendlyDbError } from "@/lib/db-errors"
import { isUuid } from "@/lib/ids"
import { assetQuantitySchema, firstIssue } from "@/lib/schemas"
import { isIsoDate, parseProjectValue , isFutureIsoDate } from "@/lib/project-validation"
import { getCurrentUser } from "@/lib/auth"
import { createClient } from "@/lib/supabase/server"
import { cleanUpDeletedAttachmentFiles } from "@/lib/attachment-files"
import { denyUnless } from "@/lib/permissions"

export type AssetInput = {
  version?: string
  purchaseDate: string
  name: string
  categoryId: string
  quantity: string
  unitCost: string
  lifespanYears: string
  noDepreciation?: boolean
  notes: string
}

export type AssetFieldErrors = {
  purchaseDate?: string
  name?: string
  categoryId?: string
  quantity?: string
  unitCost?: string
  lifespanYears?: string
}

export type AssetResult = {
  error: string | null
  fieldErrors?: AssetFieldErrors
}

export type DeleteResult = {
  error: string | null
}

export async function addAsset(input: AssetInput): Promise<AssetResult> {
  const denied = await denyUnless("assets", "add")
  if (denied) return { error: denied }
  return saveAsset(null, input)
}

export async function updateAsset(
  id: string,
  input: AssetInput,
): Promise<AssetResult> {
  const denied = await denyUnless("assets", "edit")
  if (denied) return { error: denied }
  if (!isUuid(id)) return { error: "That asset could not be found." }
  return saveAsset(id, input)
}

export async function deleteAsset(id: string): Promise<DeleteResult> {
  const denied = await denyUnless("assets", "delete")
  if (denied) return { error: denied }
  if (!isUuid(id)) return { error: "That asset could not be found." }

  const supabase = await createClient()
  const user = await getCurrentUser()
  if (!user) return { error: "You must be signed in." }

  const { data, error } = await supabase
    .from("assets")
    .delete()
    .eq("id", id)
    .select("id")

  if (error) return { error: "Could not delete this asset." }
  if (!data || data.length === 0)
    return { error: "That asset could not be found." }

  cleanUpDeletedAttachmentFiles()
  revalidatePath("/assets")
  return { error: null }
}

async function saveAsset(
  id: string | null,
  input: AssetInput,
): Promise<AssetResult> {
  const name = input.name.trim()
  const categoryId = input.categoryId.trim()
  const purchaseDate = input.purchaseDate.trim()
  const notes = input.notes.trim()
  const quantityCheck = assetQuantitySchema.safeParse({ quantity: input.quantity })
  const quantity = quantityCheck.success ? Number(input.quantity.trim()) : Number.NaN
  const unitCost = parseProjectValue(input.unitCost)
  const noDepreciation = input.noDepreciation === true
  const lifespanYears = noDepreciation ? 0 : parseInt(input.lifespanYears.trim(), 10)
  const fieldErrors: AssetFieldErrors = {}

  if (!name) fieldErrors.name = "Enter an asset name."
  if (!isIsoDate(purchaseDate))
    fieldErrors.purchaseDate = "Enter a purchase date."
  else if (isFutureIsoDate(purchaseDate))
    fieldErrors.purchaseDate = "Purchase date can't be in the future."
  if (!quantityCheck.success) {
    fieldErrors.quantity = firstIssue(quantityCheck.error, "quantity")
  }
  if (categoryId && !isUuid(categoryId)) {
    fieldErrors.categoryId = "Choose a category."
  }
  if (unitCost === null || unitCost < 0)
    fieldErrors.unitCost = "Enter a unit cost."
  if (!noDepreciation && (!Number.isFinite(lifespanYears) || lifespanYears < 1))
    fieldErrors.lifespanYears = "Enter a lifespan of at least 1 year."

  if (Object.keys(fieldErrors).length > 0) {
    return { error: null, fieldErrors }
  }

  const supabase = await createClient()
  const user = await getCurrentUser()
  if (!user) return { error: "You must be signed in." }

  const values = {
    name,
    category_id: categoryId || null,
    purchase_date: purchaseDate,
    quantity,
    unit_cost: unitCost ?? 0,
    lifespan_years: lifespanYears,
    notes: notes || null,
  }

  const { data, error } = id
    ? await eqVersion(
        supabase.from("assets").update(withVersion(values, input.version)).eq("id", id),
        input.version,
      ).select("id")
    : await supabase.from("assets").insert(values).select("id")

  if (error) return { error: staleWriteMessage(error) ?? friendlyDbError(error, "Could not save this asset.") }
  if (!data || data.length === 0)
    return { error: missedUpdateMessage(id ? input.version : undefined, "That asset could not be found.") }

  revalidatePath("/assets")
  return { error: null }
}
