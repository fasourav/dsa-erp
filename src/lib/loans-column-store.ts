import { createColumnStore } from "@/lib/column-visibility-store"
import {
  defaultLoanColumns,
  sanitizeLoanColumns,
  type LoanColumnVisibility,
} from "@/lib/loans"

export const loanColumnStore = createColumnStore<LoanColumnVisibility>(
  "dsa-erp:loans:columns:v1",
  defaultLoanColumns(),
  sanitizeLoanColumns,
)
