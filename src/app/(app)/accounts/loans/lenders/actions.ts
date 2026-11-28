"use server"

import { revalidatePath } from "next/cache"

import { getCurrentUser } from "@/lib/auth"
import { dbIssue, friendlyDbError, type DbError } from "@/lib/db-errors"
import { isUuid } from "@/lib/ids"
import {
  findLenderNameMatch,
  isLoanType,
  LENDER_NAME_TAKEN_INACTIVE_MESSAGE,
  LENDER_NAME_TAKEN_MESSAGE,
  normalizeLenderName,
} from "@/lib/loans"
import { denyUnless } from "@/lib/permissions"
import {
  eqVersion,
  missedUpdateMessage,
  staleWriteMessage,
  withVersion,
} from "@/lib/record-version"
import { createClient } from "@/lib/supabase/server"

export type LenderFormInput = {
  name: string
  lenderType: string
  contactPerson: string
  phone: string
  notes: string
}

export type LenderUpdateInput = LenderFormInput & {
  isActive: boolean
  version?: string
}

export type LenderFormFieldErrors = {
  name?: string
  lenderType?: string
  contactPerson?: string
  phone?: string
  notes?: string
}

export type LenderFormResult = {
  error: string | null
  fieldErrors?: LenderFormFieldErrors
  lenderId?: string
}

export type LenderMutationResult = {
  error: string | null
}

function revalidateLenders(lenderId?: string) {
  revalidatePath("/accounts/loans")
  revalidatePath("/accounts/loans/[id]", "page")
  revalidatePath("/accounts/loans/lenders")
  revalidatePath("/accounts/loans/lenders/[id]", "page")
  if (lenderId) {
    revalidatePath(`/accounts/loans/lenders/${lenderId}`)
  }
  revalidatePath("/accounts/bank")
  revalidatePath("/reports")
  revalidatePath("/reports", "layout")
  revalidatePath("/dashboard")
}

function validateLenderInput(input: LenderFormInput): {
  name: string
  lenderType: string
  contactPerson: string
  phone: string
  notes: string
  fieldErrors: LenderFormFieldErrors
} {
  const name = normalizeLenderName(input.name)
  const lenderType = input.lenderType.trim()
  const contactPerson = input.contactPerson.trim()
  const phone = input.phone.trim()
  const notes = input.notes.trim()
  const fieldErrors: LenderFormFieldErrors = {}

  if (!name) {
    fieldErrors.name = "Enter the lender's name."
  } else if (name.length > 120) {
    fieldErrors.name = "Keep the lender name to 120 characters or fewer."
  }

  if (!isLoanType(lenderType)) {
    fieldErrors.lenderType = "Choose a lender type."
  }

  if (contactPerson.length > 120) {
    fieldErrors.contactPerson =
      "Keep the contact person to 120 characters or fewer."
  }

  if (phone.length > 40) {
    fieldErrors.phone = "Keep the phone number to 40 characters or fewer."
  }

  if (notes.length > 1000) {
    fieldErrors.notes = "Keep notes to 1,000 characters or fewer."
  }

  return { name, lenderType, contactPerson, phone, notes, fieldErrors }
}

function mapLenderDbFieldError(
  error: DbError | null | undefined,
): LenderFormFieldErrors | null {
  const issue = dbIssue(error)
  if (!issue?.field) return null
  switch (issue.field) {
    case "name":
      return { name: issue.message }
    case "lenderType":
      return { lenderType: issue.message }
    case "contactPerson":
      return { contactPerson: issue.message }
    case "phone":
      return { phone: issue.message }
    case "notes":
      return { notes: issue.message }
    default:
      return null
  }
}

export async function addLender(
  input: LenderFormInput,
): Promise<LenderFormResult> {
  const denied = await denyUnless("loans", "add")
  if (denied) return { error: denied }

  const { name, lenderType, contactPerson, phone, notes, fieldErrors } =
    validateLenderInput(input)
  if (Object.keys(fieldErrors).length > 0 || !isLoanType(lenderType)) {
    return { error: null, fieldErrors }
  }

  const supabase = await createClient()
  const user = await getCurrentUser()
  if (!user) {
    return { error: "You must be signed in." }
  }

  const existing = await supabase
    .from("lenders")
    .select("id, name, is_active")
  if (existing.error) {
    return { error: "Could not save this lender." }
  }
  const match = findLenderNameMatch(existing.data ?? [], name)
  if (match) {
    return {
      error: null,
      fieldErrors: {
        name: match.isActive
          ? LENDER_NAME_TAKEN_MESSAGE
          : LENDER_NAME_TAKEN_INACTIVE_MESSAGE,
      },
    }
  }

  const inserted = await supabase
    .from("lenders")
    .insert({
      name,
      lender_type: lenderType,
      contact_person: contactPerson || null,
      phone: phone || null,
      notes: notes || null,
    })
    .select("id")
    .single()

  if (inserted.error || !inserted.data?.id) {
    const mapped = mapLenderDbFieldError(inserted.error)
    if (mapped) {
      return { error: null, fieldErrors: mapped }
    }
    return {
      error: friendlyDbError(inserted.error, "Could not save this lender."),
    }
  }

  revalidateLenders(inserted.data.id)
  return { error: null, lenderId: inserted.data.id }
}

export async function updateLender(
  id: string,
  input: LenderUpdateInput,
): Promise<LenderFormResult> {
  const denied = await denyUnless("loans", "edit")
  if (denied) return { error: denied }
  if (!isUuid(id)) {
    return { error: "That lender could not be found." }
  }

  const { name, lenderType, contactPerson, phone, notes, fieldErrors } =
    validateLenderInput(input)
  if (Object.keys(fieldErrors).length > 0 || !isLoanType(lenderType)) {
    return { error: null, fieldErrors }
  }

  const supabase = await createClient()
  const user = await getCurrentUser()
  if (!user) {
    return { error: "You must be signed in." }
  }

  const existing = await supabase
    .from("lenders")
    .select("id, name, is_active")
  if (existing.error) {
    return { error: "Could not save this lender." }
  }
  const match = findLenderNameMatch(existing.data ?? [], name, id)
  if (match) {
    return {
      error: null,
      fieldErrors: {
        name: match.isActive
          ? LENDER_NAME_TAKEN_MESSAGE
          : LENDER_NAME_TAKEN_INACTIVE_MESSAGE,
      },
    }
  }

  const values = {
    name,
    lender_type: lenderType,
    contact_person: contactPerson || null,
    phone: phone || null,
    notes: notes || null,
    is_active: Boolean(input.isActive),
  }

  const { data, error } = await eqVersion(
    supabase
      .from("lenders")
      .update(withVersion(values, input.version))
      .eq("id", id),
    input.version,
  ).select("id")

  if (error) {
    const stale = staleWriteMessage(error)
    if (stale) return { error: stale }
    const mapped = mapLenderDbFieldError(error)
    if (mapped) {
      return { error: null, fieldErrors: mapped }
    }
    return { error: friendlyDbError(error, "Could not save this lender.") }
  }

  if (!data || data.length === 0) {
    return {
      error: missedUpdateMessage(input.version, "That lender could not be found."),
    }
  }

  revalidateLenders(id)
  return { error: null, lenderId: id }
}

export async function setLenderActive(
  id: string,
  isActive: boolean,
  version?: string,
): Promise<LenderMutationResult> {
  const denied = await denyUnless("loans", "edit")
  if (denied) return { error: denied }
  if (!isUuid(id)) {
    return { error: "That lender could not be found." }
  }

  const supabase = await createClient()
  const user = await getCurrentUser()
  if (!user) {
    return { error: "You must be signed in." }
  }

  const { data, error } = await eqVersion(
    supabase
      .from("lenders")
      .update(withVersion({ is_active: Boolean(isActive) }, version))
      .eq("id", id),
    version,
  ).select("id")

  if (error) {
    const stale = staleWriteMessage(error)
    if (stale) return { error: stale }
    return {
      error: friendlyDbError(
        error,
        isActive
          ? "Could not activate this lender."
          : "Could not deactivate this lender.",
      ),
    }
  }

  if (!data || data.length === 0) {
    return {
      error: missedUpdateMessage(version, "That lender could not be found."),
    }
  }

  revalidateLenders(id)
  return { error: null }
}

export async function deleteLender(id: string): Promise<LenderMutationResult> {
  const denied = await denyUnless("loans", "delete")
  if (denied) return { error: denied }
  if (!isUuid(id)) {
    return { error: "That lender could not be found." }
  }

  const supabase = await createClient()
  const user = await getCurrentUser()
  if (!user) {
    return { error: "You must be signed in." }
  }

  const { data, error } = await supabase
    .from("lenders")
    .delete()
    .eq("id", id)
    .select("id")

  if (error) {
    return { error: friendlyDbError(error, "Could not delete this lender.") }
  }

  if (!data || data.length === 0) {
    return { error: "That lender could not be found." }
  }

  revalidateLenders()
  return { error: null }
}
