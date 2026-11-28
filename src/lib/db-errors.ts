import { formatMoney } from "@/lib/format"

export type DbError = {
  code?: string
  message?: string
  details?: string | null
  hint?: string | null
}

export function errorText(error: DbError | null | undefined): string {
  return error?.message ?? ""
}

export function isCheckViolation(error: DbError | null | undefined): boolean {
  return error?.code === "23514" || /check constraint/i.test(errorText(error))
}

export function isUniqueViolation(error: DbError | null | undefined): boolean {
  return error?.code === "23505" || /duplicate key/i.test(errorText(error))
}

export function isForeignKeyViolation(error: DbError | null | undefined): boolean {
  return error?.code === "23503" || /foreign key/i.test(errorText(error))
}

export function mentions(error: DbError | null | undefined, text: string): boolean {
  return errorText(error).toLowerCase().includes(text.toLowerCase())
}

export function insufficientBalanceMessage(
  accountName: string,
  available: number,
  needed: number,
): string {
  const name = accountName.trim() || "this account"
  return `Insufficient balance in ${name}: ${formatMoney(available)} available, ${formatMoney(needed)} needed.`
}

const constraintMessages: Record<string, { message: string; field?: string }> = {
  clients_display_name_ci: {
    message: "A client with this name already exists.",
    field: "name",
  },
  clients_unique_name_phone: {
    message: "A client with this name already exists.",
    field: "name",
  },
  clients_unique_name_without_phone: {
    message: "A client with this name already exists.",
    field: "name",
  },
  vendors_display_name_ci: {
    message: "A vendor with this name already exists.",
    field: "name",
  },
  bank_accounts_name_ci: {
    message: "A bank account with this name already exists.",
    field: "name",
  },
  budgets_department_id_period_year_period_month_key: {
    message: "A budget for this department and month already exists.",
    field: "departmentId",
  },
  document_templates_kind_name_key: {
    message: "A template with this name already exists for that document kind.",
    field: "name",
  },
  document_templates_payload_check: {
    message: "Lines need a description, unit, quantity, and rate. Milestone percents must total 100.",
    field: "milestones",
  },
  project_budget_lines_project_category_key: {
    message: "This project already has a budget line for that category.",
    field: "categoryId",
  },
  payroll_runs_period_year_period_month_key: {
    message: "Salaries for this month are already paid.",
    field: "month",
  },
  employees_employee_code_key: {
    message: "That employee code is already in use.",
    field: "employeeCode",
  },
  employees_leave_after_join: {
    message: "Leave date cannot be before the joining date.",
    field: "leaveDate",
  },
  projects_started_on_launch: {
    message: "Use a date on or after 01 Jan 2021.",
    field: "startedOn",
  },
  leads_added_on_launch: {
    message: "Use a date on or after 01 Jan 2021.",
    field: "addedOn",
  },
  projects_total_value_check: {
    message: "Enter an amount greater than 0.",
    field: "totalValue",
  },
  vendor_purchase_orders_total_value_check: {
    message: "Enter an amount greater than 0.",
    field: "totalValue",
  },
  budgets_period_year_check: {
    message: "Enter a year from 2021 onward.",
    field: "periodYear",
  },
  leads_email_format: {
    message: "Enter a valid email address.",
    field: "email",
  },
  leads_phone_digits: {
    message: "Enter a phone number with at least 11 digits.",
    field: "phone",
  },
  assets_quantity_check: {
    message: "Enter a whole quantity of at least 1.",
    field: "quantity",
  },
  client_payments_client_invoice_id_fkey: {
    message: "This invoice has payments and cannot be deleted.",
  },
  vendor_payments_vendor_invoice_id_fkey: {
    message: "This invoice has payments and cannot be deleted.",
  },
  loan_entries_loan_id_fkey: {
    message: "Delete its disbursements and repayments first.",
  },
  loan_entries_bank_account_id_fkey: {
    message: "Choose a bank account.",
    field: "bankAccountId",
  },
  lenders_name_ci: {
    message: "A lender with this name already exists.",
    field: "name",
  },
  lenders_name_check: {
    message: "Enter a lender name (up to 120 characters).",
    field: "name",
  },
  lenders_lender_type_check: {
    message: "Choose a lender type.",
    field: "lenderType",
  },
  lenders_contact_person_check: {
    message: "Keep the contact person to 120 characters or fewer.",
    field: "contactPerson",
  },
  lenders_phone_check: {
    message: "Keep the phone number to 40 characters or fewer.",
    field: "phone",
  },
  lenders_notes_check: {
    message: "Keep notes to 1,000 characters or fewer.",
    field: "notes",
  },
  loans_lender_id_fkey: {
    message: "This lender has loans and can't be deleted. Set it to Inactive instead.",
  },
  loans_lender_name_check: {
    message: "Enter a lender name (up to 120 characters).",
    field: "lenderName",
  },
  loans_loan_type_check: {
    message: "Choose a loan type.",
    field: "loanType",
  },
  loans_reference_check: {
    message: "Keep the reference to 80 characters or fewer.",
    field: "reference",
  },
  loans_principal_check: {
    message: "Enter a principal greater than 0.",
    field: "principal",
  },
  loans_interest_rate_check: {
    message: "Enter an interest rate from 0 to 100%.",
    field: "interestRate",
  },
  loans_term_months_check: {
    message: "Enter a term from 1 to 600 months.",
    field: "termMonths",
  },
  loans_status_check: {
    message: "Choose a valid loan status.",
  },
  loans_notes_check: {
    message: "Keep notes to 1,000 characters or fewer.",
    field: "notes",
  },
  loan_entries_kind_check: {
    message: "Choose a valid entry type.",
  },
  loan_entries_principal_amount_check: {
    message: "Principal amount cannot be negative.",
    field: "principalAmount",
  },
  loan_entries_interest_amount_check: {
    message: "Interest amount cannot be negative.",
    field: "interestAmount",
  },
  loan_entries_amount_check: {
    message: "Enter an amount greater than 0.",
    field: "amount",
  },
  loan_entries_notes_check: {
    message: "Keep notes to 1,000 characters or fewer.",
    field: "notes",
  },
  loan_entries_kind_shape: {
    message: "Enter an amount greater than 0.",
    field: "amount",
  },
  departments_name_key: {
    message: "An item with this name already exists.",
    field: "name",
  },
  departments_name_ci: {
    message: "An item with this name already exists.",
    field: "name",
  },
  project_types_name_key: {
    message: "An item with this name already exists.",
    field: "name",
  },
  project_types_name_ci: {
    message: "An item with this name already exists.",
    field: "name",
  },
  project_phases_name_key: {
    message: "An item with this name already exists.",
    field: "name",
  },
  project_phases_name_ci: {
    message: "An item with this name already exists.",
    field: "name",
  },
  office_expense_categories_report_group_check: {
    message: "Choose a report group.",
    field: "reportGroup",
  },
  office_expense_categories_name_key: {
    message: "An item with this name already exists.",
    field: "name",
  },
  office_expense_categories_name_ci: {
    message: "An item with this name already exists.",
    field: "name",
  },
  project_expense_categories_name_key: {
    message: "An item with this name already exists.",
    field: "name",
  },
  project_expense_categories_name_ci: {
    message: "An item with this name already exists.",
    field: "name",
  },
  payment_methods_name_key: {
    message: "An item with this name already exists.",
    field: "name",
  },
  payment_methods_name_ci: {
    message: "An item with this name already exists.",
    field: "name",
  },
}

export type DbIssue = {
  message: string
  field: string | null
}

export function dbIssue(error: DbError | null | undefined): DbIssue | null {
  if (!error) return null

  const balance = balanceIssue(error)
  if (balance) return balance

  if (/operational purchase order/i.test(errorText(error))) {
    return {
      message:
        "Vendor costs go through an Operational Purchase Order, then a vendor bill and a vendor payment.",
      field: null,
    }
  }

  const name = constraintName(error)
  if (name && constraintMessages[name]) {
    const known = constraintMessages[name]
    return { message: known.message, field: known.field ?? null }
  }

  const raised = raisedMessage(error)
  if (raised) return { message: raised, field: raisedFields[raised] ?? null }

  if (isUniqueViolation(error)) {
    return { message: "A record with these values already exists.", field: null }
  }

  if (isForeignKeyViolation(error)) {
    const text = `${error.message ?? ""} ${error.details ?? ""}`
    if (/update or delete|still referenced|restrict/i.test(text)) {
      return { message: "This record is in use and cannot be deleted.", field: null }
    }
    return { message: "Choose a value that still exists.", field: null }
  }

  if (isCheckViolation(error)) {
    return { message: "This value is not allowed.", field: null }
  }

  return null
}

export function friendlyDbError(
  error: DbError | null | undefined,
  fallback: string,
): string {
  return dbIssue(error)?.message ?? fallback
}

function balanceIssue(error: DbError): DbIssue | null {
  if (error.message === "INSUFFICIENT_BALANCE") {
    const name = error.details?.trim() || "this account"
    const [availableText, neededText] = (error.hint ?? "").split(",")
    const available = Number(availableText)
    const needed = Number(neededText)
    if (availableText && neededText && Number.isFinite(available) && Number.isFinite(needed)) {
      return {
        message: insufficientBalanceMessage(name, available, needed),
        field: "bankAccountId",
      }
    }
    return { message: `Insufficient balance in ${name}.`, field: "bankAccountId" }
  }

  if (/bank balance negative/i.test(error.message ?? "")) {
    return {
      message: "This would make the bank balance negative.",
      field: "bankAccountId",
    }
  }

  return null
}

function constraintName(error: DbError): string | null {
  const text = `${error.message ?? ""} ${error.details ?? ""}`
  const match = /constraint "([^"]+)"/.exec(text)
  return match?.[1] ?? null
}

const raisedFields: Record<string, string> = {
  "This date can't be earlier than the loan's start date.": "entryDate",
  "The start date can't be later than an existing disbursement or repayment.": "startDate",
  "A repayment can't be dated before the loan money it repays was received.": "entryDate",
  "Choose an active bank account.": "bankAccountId",
  "Choose an active lender.": "lenderId",
  "Choose a lender.": "lenderId",
  "Start date can't be in the future.": "startDate",
  "Entry date can't be in the future.": "entryDate",
}

const trustedRaisedMessages = new Set<string>([
  ...Object.keys(raisedFields),
  "Loan could not be found.",
  "Lender could not be found.",
])

function raisedMessage(error: DbError): string | null {
  const message = error.message?.trim() ?? ""
  if (!message || message.length > 240) return null
  if (trustedRaisedMessages.has(message)) return message
  if (
    /violates|duplicate key|syntax error|permission denied|stack|SQLSTATE|relation "|column "|deadlock|could not|schema cache/i.test(
      message,
    )
  ) {
    return null
  }
  if (message === "INSUFFICIENT_BALANCE") return null
  return message
}
