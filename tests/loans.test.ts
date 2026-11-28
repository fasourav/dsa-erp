import assert from "node:assert/strict"
import module from "node:module"
import path from "node:path"
import test from "node:test"
import { pathToFileURL } from "node:url"

module.registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) {
      const target = path.resolve(
        process.cwd(),
        "src",
        `${specifier.slice(2)}.ts`,
      )
      return nextResolve(pathToFileURL(target).href, context)
    }
    return nextResolve(specifier, context)
  },
})

const {
  addMonthsIso,
  buildLenderStatement,
  capStartDateMax,
  computeLoanSchedule,
  ENTRY_BEFORE_START_MESSAGE,
  estimatedEmiSplit,
  findLenderNameMatch,
  firstUnfundedRepaymentDate,
  isIsoBefore,
  LENDER_EXISTS_INACTIVE_MESSAGE,
  LENDER_EXISTS_PICK_MESSAGE,
  LENDER_NAME_TAKEN_INACTIVE_MESSAGE,
  LENDER_NAME_TAKEN_MESSAGE,
  lenderNameKey,
  lenderSearchText,
  normalizeLenderName,
  REPAYMENT_BEFORE_FUNDS_MESSAGE,
  sortLenders,
  START_AFTER_ENTRY_MESSAGE,
  summarizeLenders,
} = await import("../src/lib/loans.ts")

const { dbIssue, friendlyDbError } = await import("../src/lib/db-errors.ts")
const { bankSourceLabel, isBankSourceKind } = await import("../src/lib/bank.ts")
const { allows } = await import("../src/lib/access.ts")

test("ISO loan date comparisons and month stepping never shift across timezones", () => {
  assert.equal(isIsoBefore("2026-03-16", "2026-03-17"), true)
  assert.equal(isIsoBefore("2026-03-17", "2026-03-17"), false)
  assert.equal(isIsoBefore("2026-03-18", "2026-03-17"), false)

  assert.equal(addMonthsIso("2026-01-31", 1), "2026-02-28")
  assert.equal(addMonthsIso("2024-01-31", 1), "2024-02-29")
  assert.equal(addMonthsIso("2026-03-17", 12), "2027-03-17")

  assert.equal(capStartDateMax("2026-11-28", "2026-03-17"), "2026-03-17")
  assert.equal(capStartDateMax("2026-03-10", "2026-03-17"), "2026-03-10")
  assert.equal(capStartDateMax("2026-11-28", ""), "2026-11-28")
})

test("computeLoanSchedule returns null when rate or term is unset and computes reducing-balance EMI otherwise", () => {
  assert.equal(
    computeLoanSchedule({
      principal: 188_500,
      interestRate: null,
      termMonths: 12,
      startDate: "2026-03-17",
      principalRepaid: 0,
      todayIso: "2026-05-01",
    }),
    null,
  )

  const zeroRate = computeLoanSchedule({
    principal: 120_000,
    interestRate: 0,
    termMonths: 12,
    startDate: "2026-01-15",
    principalRepaid: 20_000,
    todayIso: "2026-04-20",
  })
  assert.ok(zeroRate)
  assert.equal(zeroRate.monthlyEmi, 10_000)
  assert.equal(zeroRate.totalInterest, 0)
  assert.equal(zeroRate.totalPayable, 120_000)
  assert.equal(zeroRate.rows.length, 12)
  assert.equal(zeroRate.rows[0]?.status, "paid")
  assert.equal(zeroRate.rows[1]?.status, "paid")
  assert.equal(zeroRate.rows[2]?.status, "due")
  assert.equal(zeroRate.rows[3]?.status, "upcoming")

  const interestSchedule = computeLoanSchedule({
    principal: 100_000,
    interestRate: 12,
    termMonths: 12,
    startDate: "2026-01-01",
    principalRepaid: 0,
    todayIso: "2026-01-01",
  })
  assert.ok(interestSchedule)
  assert.equal(interestSchedule.rows.length, 12)
  assert.equal(interestSchedule.rows[0]?.interest, 1_000)
  assert.equal(interestSchedule.rows[11]?.closingBalance, 0)
  const sumPrincipal = Math.round(
    interestSchedule.rows.reduce((sum, r) => sum + r.principal, 0) * 100,
  ) / 100
  assert.equal(sumPrincipal, 100_000)

  const split = estimatedEmiSplit({
    principal: 100_000,
    outstanding: 100_000,
    interestRate: 12,
    termMonths: 12,
  })
  assert.ok(split)
  assert.equal(split.interest, 1_000)
  assert.ok(split.principal > 7_800 && split.principal < 8_000)
})

test("dbIssue maps loan date guard messages to entryDate and startDate fields", () => {
  assert.deepEqual(
    dbIssue({ code: "P0001", message: ENTRY_BEFORE_START_MESSAGE }),
    { message: ENTRY_BEFORE_START_MESSAGE, field: "entryDate" },
  )
  assert.deepEqual(
    dbIssue({ code: "P0001", message: START_AFTER_ENTRY_MESSAGE }),
    { message: START_AFTER_ENTRY_MESSAGE, field: "startDate" },
  )
  assert.deepEqual(
    dbIssue({
      code: "23503",
      message:
        'update or delete on table "loans" violates foreign key constraint "loan_entries_loan_id_fkey"',
    }),
    { message: "Delete its disbursements and repayments first.", field: null },
  )
})

test("bankSourceLabel recognizes loan_received and loan_repayment", () => {
  assert.equal(isBankSourceKind("loan_received"), true)
  assert.equal(isBankSourceKind("loan_repayment"), true)
  assert.equal(bankSourceLabel("loan_received"), "Loan Received")
  assert.equal(bankSourceLabel("loan_repayment"), "Loan Repayment")
})

test("firstUnfundedRepaymentDate rejects repayments dated before enough funds arrived", () => {
  assert.equal(
    firstUnfundedRepaymentDate([
      { kind: "disbursement", entryDate: "2026-11-01", principal: 50_000 },
      { kind: "disbursement", entryDate: "2026-11-20", principal: 50_000 },
      { kind: "repayment", entryDate: "2026-11-10", principal: 80_000 },
    ]),
    "2026-11-10",
  )

  const validEntries = [
    { kind: "disbursement", entryDate: "2026-11-01", principal: 50_000 },
    { kind: "disbursement", entryDate: "2026-11-20", principal: 50_000 },
    { kind: "repayment", entryDate: "2026-11-10", principal: 50_000 },
    { kind: "repayment", entryDate: "2026-11-20", principal: 30_000 },
  ]
  assert.equal(firstUnfundedRepaymentDate(validEntries), null)

  assert.equal(
    firstUnfundedRepaymentDate([
      { kind: "repayment", entryDate: "2026-11-15", principal: 25_000 },
      { kind: "disbursement", entryDate: "2026-11-15", principal: 25_000 },
    ]),
    null,
  )

  assert.equal(firstUnfundedRepaymentDate(validEntries.slice(1)), "2026-11-10")

  assert.equal(
    firstUnfundedRepaymentDate([
      { kind: "disbursement", entryDate: "2026-11-01", principal: 0.1 },
      { kind: "disbursement", entryDate: "2026-11-02", principal: 0.2 },
      { kind: "repayment", entryDate: "2026-11-03", principal: 0.3 },
    ]),
    null,
  )

  assert.equal(firstUnfundedRepaymentDate([]), null)

  assert.equal(
    firstUnfundedRepaymentDate([
      { kind: "repayment", entryDate: "2026-11-05", principal: 0 },
    ]),
    "2026-11-05",
  )

  assert.equal(
    firstUnfundedRepaymentDate([
      { kind: "disbursement", entryDate: "2026-11-10", principal: 50_000 },
      { kind: "repayment", entryDate: "2026-11-08", principal: 0 },
    ]),
    "2026-11-08",
  )

  assert.equal(
    firstUnfundedRepaymentDate([
      { kind: "disbursement", entryDate: "2026-11-10", principal: 50_000 },
      { kind: "repayment", entryDate: "2026-11-10", principal: 0 },
    ]),
    null,
  )
})

test("dbIssue maps M4 loan guard messages and keeps raw serialization errors masked", () => {
  assert.deepEqual(
    dbIssue({ code: "P0001", message: REPAYMENT_BEFORE_FUNDS_MESSAGE }),
    { message: REPAYMENT_BEFORE_FUNDS_MESSAGE, field: "entryDate" },
  )
  assert.deepEqual(
    dbIssue({ code: "P0001", message: "Choose an active bank account." }),
    { message: "Choose an active bank account.", field: "bankAccountId" },
  )
  assert.deepEqual(
    dbIssue({ code: "P0001", message: "Loan could not be found." }),
    { message: "Loan could not be found.", field: null },
  )
  assert.equal(
    dbIssue({
      code: "40001",
      message: "could not serialize access due to concurrent update",
    }),
    null,
  )
  assert.equal(
    friendlyDbError(
      {
        code: "40001",
        message: "could not serialize access due to concurrent update",
      },
      "Could not save this loan.",
    ),
    "Could not save this loan.",
  )
})

test("allows requires showFinancials for non-owner loans access while leaving owners and other modules intact", () => {
  const fullGrant = { view: true, add: true, edit: true, delete: true }
  const baseAccess = {
    userId: "00000000-0000-0000-0000-000000000001",
    role: "accountant",
    status: "active" as const,
    showFinancials: false,
    isOwner: false,
    displayName: "Staff User",
    email: "staff@example.com",
    designation: null,
    avatarPath: null,
    signaturePath: null,
    grants: {
      loans: fullGrant,
      banking: fullGrant,
    },
    ownersOnly: ["settings", "users", "backups"],
  }

  for (const action of ["view", "add", "edit", "delete"] as const) {
    assert.equal(allows(baseAccess, "loans", action), false)
    assert.equal(
      allows({ ...baseAccess, showFinancials: true }, "loans", action),
      true,
    )
    assert.equal(
      allows({ ...baseAccess, role: "owner", isOwner: true }, "loans", action),
      true,
    )
  }

  assert.equal(allows(baseAccess, "banking", "view"), true)

  const noBankingAccess = {
    ...baseAccess,
    showFinancials: true,
    grants: { loans: fullGrant },
  }
  const viewOnlyBankingAccess = {
    ...baseAccess,
    showFinancials: true,
    grants: {
      loans: fullGrant,
      banking: { view: true, add: false, edit: false, delete: false },
    },
  }
  const ownerNoBankingNoFinancials = {
    ...baseAccess,
    role: "owner",
    isOwner: true,
    showFinancials: false,
    grants: { loans: fullGrant },
  }

  for (const action of ["view", "add", "edit", "delete"] as const) {
    assert.equal(allows(noBankingAccess, "loans", action), false)
    assert.equal(allows(viewOnlyBankingAccess, "loans", action), true)
    assert.equal(allows(ownerNoBankingNoFinancials, "loans", action), true)
  }
})

test("normalizeLenderName and lenderNameKey collapse extra spaces and compare case-insensitively", () => {
  assert.equal(normalizeLenderName("  BRAC   Bank "), "BRAC Bank")
  assert.equal(lenderNameKey("  BRAC   Bank "), "brac bank")
  assert.equal(lenderNameKey("brac bank"), lenderNameKey("BRAC  BANK"))
})

test("summarizeLenders aggregates per-lender loan counts and balances and zeroes lenders with no loans", () => {
  const summarized = summarizeLenders(
    [
      {
        id: "lender-1",
        name: "BRAC Bank",
        lenderType: "bank",
        contactPerson: "Rahim Uddin",
        phone: "01711-000000",
        notes: "",
        isActive: true,
        createdAt: "2026-01-01T00:00:00Z",
        updatedAt: "2026-01-01T00:00:00Z",
        createdByName: "Owner",
      },
      {
        id: "lender-2",
        name: "Saifur Rahman Jony",
        lenderType: "personal",
        contactPerson: "",
        phone: "",
        notes: "Old lender",
        isActive: false,
        createdAt: "2026-01-02T00:00:00Z",
        updatedAt: "2026-01-02T00:00:00Z",
        createdByName: "Owner",
      },
    ],
    [
      {
        lenderId: "lender-1",
        status: "active",
        disbursed: 100_000,
        principalRepaid: 30_000,
        interestPaid: 4_500,
        outstanding: 70_000,
      },
      {
        lenderId: "lender-1",
        status: "closed",
        disbursed: 50_000,
        principalRepaid: 50_000,
        interestPaid: 2_500,
        outstanding: 0,
      },
    ],
  )

  assert.equal(summarized.length, 2)
  assert.deepEqual(
    {
      loanCount: summarized[0]?.loanCount,
      activeLoanCount: summarized[0]?.activeLoanCount,
      borrowed: summarized[0]?.borrowed,
      principalRepaid: summarized[0]?.principalRepaid,
      interestPaid: summarized[0]?.interestPaid,
      outstanding: summarized[0]?.outstanding,
    },
    {
      loanCount: 2,
      activeLoanCount: 1,
      borrowed: 150_000,
      principalRepaid: 80_000,
      interestPaid: 7_000,
      outstanding: 70_000,
    },
  )
  assert.deepEqual(
    {
      loanCount: summarized[1]?.loanCount,
      activeLoanCount: summarized[1]?.activeLoanCount,
      borrowed: summarized[1]?.borrowed,
      principalRepaid: summarized[1]?.principalRepaid,
      interestPaid: summarized[1]?.interestPaid,
      outstanding: summarized[1]?.outstanding,
    },
    {
      loanCount: 0,
      activeLoanCount: 0,
      borrowed: 0,
      principalRepaid: 0,
      interestPaid: 0,
      outstanding: 0,
    },
  )
})

test("buildLenderStatement orders entries oldest first with disbursements before same-day repayments and tracks running outstanding", () => {
  const statement = buildLenderStatement(
    [
      { id: "loan-a", reference: "LN-001" },
      { id: "loan-b", reference: "" },
    ],
    new Map([
      [
        "loan-a",
        [
          {
            id: "entry-3",
            loanId: "loan-a",
            kind: "repayment" as const,
            entryDate: "2026-03-10",
            bankAccountId: "bank-1",
            bankAccountName: "Operating",
            principalAmount: 30_000,
            interestAmount: 2_000,
            amount: 32_000,
            paymentMethod: "Bank Transfer",
            notes: "First installment",
            createdAt: "2026-03-10T08:00:00Z",
            updatedAt: "2026-03-10T08:00:00Z",
            createdByName: "Owner",
          },
          {
            id: "entry-1",
            loanId: "loan-a",
            kind: "disbursement" as const,
            entryDate: "2026-02-01",
            bankAccountId: "bank-1",
            bankAccountName: "Operating",
            principalAmount: 100_000,
            interestAmount: 0,
            amount: 100_000,
            paymentMethod: "Bank Transfer",
            notes: "",
            createdAt: "2026-02-01T10:00:00Z",
            updatedAt: "2026-02-01T10:00:00Z",
            createdByName: "Owner",
          },
        ],
      ],
      [
        "loan-b",
        [
          {
            id: "entry-2",
            loanId: "loan-b",
            kind: "disbursement" as const,
            entryDate: "2026-03-10",
            bankAccountId: "bank-1",
            bankAccountName: "Operating",
            principalAmount: 50_000,
            interestAmount: 0,
            amount: 50_000,
            paymentMethod: "Cheque",
            notes: "Second loan",
            createdAt: "2026-03-10T12:00:00Z",
            updatedAt: "2026-03-10T12:00:00Z",
            createdByName: "Owner",
          },
        ],
      ],
    ]),
  )

  assert.deepEqual(
    statement.map((line) => ({
      entryId: line.entryId,
      loanLabel: line.loanLabel,
      kind: line.kind,
      outstandingAfter: line.outstandingAfter,
    })),
    [
      {
        entryId: "entry-1",
        loanLabel: "LN-001",
        kind: "disbursement",
        outstandingAfter: 100_000,
      },
      {
        entryId: "entry-2",
        loanLabel: "",
        kind: "disbursement",
        outstandingAfter: 150_000,
      },
      {
        entryId: "entry-3",
        loanLabel: "LN-001",
        kind: "repayment",
        outstandingAfter: 120_000,
      },
    ],
  )
})

test("sortLenders and lenderSearchText sort and match lender attributes", () => {
  const rows = summarizeLenders(
    [
      {
        id: "l-b",
        name: "City Bank",
        lenderType: "bank",
        contactPerson: "Nadia Karim",
        phone: "01819-111222",
        notes: "",
        isActive: true,
        createdAt: "2026-01-01T00:00:00Z",
        updatedAt: "2026-01-01T00:00:00Z",
        createdByName: "Owner",
      },
      {
        id: "l-a",
        name: "Apex Director",
        lenderType: "director",
        contactPerson: "",
        phone: "",
        notes: "Retired facility",
        isActive: false,
        createdAt: "2026-01-01T00:00:00Z",
        updatedAt: "2026-01-01T00:00:00Z",
        createdByName: "Owner",
      },
    ],
    [
      {
        lenderId: "l-b",
        status: "active",
        disbursed: 20_000,
        principalRepaid: 0,
        interestPaid: 0,
        outstanding: 20_000,
      },
      {
        lenderId: "l-a",
        status: "active",
        disbursed: 90_000,
        principalRepaid: 10_000,
        interestPaid: 0,
        outstanding: 80_000,
      },
    ],
  )

  assert.deepEqual(
    sortLenders(rows, { key: "name", direction: "asc" }).map((r) => r.id),
    ["l-a", "l-b"],
  )
  assert.deepEqual(
    sortLenders(rows, { key: "name", direction: "desc" }).map((r) => r.id),
    ["l-b", "l-a"],
  )
  assert.deepEqual(
    sortLenders(rows, { key: "outstanding", direction: "desc" }).map(
      (r) => r.id,
    ),
    ["l-a", "l-b"],
  )

  const cityText = lenderSearchText(rows[0]!).toLowerCase()
  const apexText = lenderSearchText(rows[1]!).toLowerCase()
  assert.equal(cityText.includes("city bank"), true)
  assert.equal(cityText.includes("nadia karim"), true)
  assert.equal(apexText.includes("inactive"), true)
})

test("dbIssue and friendlyDbError map M5 lender constraints and raised errors", () => {
  const fkError = {
    code: "23503",
    message:
      'update or delete on table "lenders" violates foreign key constraint "loans_lender_id_fkey" on table "loans"',
  }
  assert.deepEqual(dbIssue(fkError), {
    message:
      "This lender has loans and can't be deleted. Set it to Inactive instead.",
    field: null,
  })
  assert.equal(
    friendlyDbError(fkError, "Could not delete this lender."),
    "This lender has loans and can't be deleted. Set it to Inactive instead.",
  )

  const uniqueError = {
    code: "23505",
    message:
      'duplicate key value violates unique constraint "lenders_name_ci"',
  }
  assert.deepEqual(dbIssue(uniqueError), {
    message: "A lender with this name already exists.",
    field: "name",
  })
  assert.equal(
    friendlyDbError(uniqueError, "Could not save this lender."),
    "A lender with this name already exists.",
  )

  assert.deepEqual(
    dbIssue({ code: "P0001", message: "Choose an active lender." }),
    { message: "Choose an active lender.", field: "lenderId" },
  )
  assert.deepEqual(
    dbIssue({ code: "P0001", message: "Choose a lender." }),
    { message: "Choose a lender.", field: "lenderId" },
  )
  assert.deepEqual(
    dbIssue({ code: "P0001", message: "Lender could not be found." }),
    { message: "Lender could not be found.", field: null },
  )
})

test("findLenderNameMatch flags inactive matches and ignores the edited lender", () => {
  const rows = [
    { id: "lender-active", name: "BRAC Bank", is_active: true },
    { id: "lender-inactive", name: "Saifur Rahman Jony", is_active: false },
    { id: "lender-null", name: "City Bank", is_active: null },
  ]

  const activeMatch = findLenderNameMatch(rows, "  brac   BANK ")
  assert.ok(activeMatch)
  assert.deepEqual(activeMatch, { id: "lender-active", isActive: true })

  const inactiveMatch = findLenderNameMatch(rows, "saifur rahman   jony")
  assert.ok(inactiveMatch)
  assert.deepEqual(inactiveMatch, { id: "lender-inactive", isActive: false })

  assert.deepEqual(findLenderNameMatch(rows, "city bank"), {
    id: "lender-null",
    isActive: true,
  })

  assert.equal(
    findLenderNameMatch(rows, "BRAC Bank", "lender-active"),
    null,
  )
  assert.equal(
    findLenderNameMatch(rows, "Saifur Rahman Jony", "lender-inactive"),
    null,
  )
  assert.equal(findLenderNameMatch(rows, "   "), null)

  assert.equal(
    LENDER_EXISTS_PICK_MESSAGE,
    "That lender already exists. Choose it from the list.",
  )
  assert.equal(
    LENDER_EXISTS_INACTIVE_MESSAGE,
    "That lender exists but is Inactive. Reactivate it in Lenders.",
  )
  assert.equal(
    LENDER_NAME_TAKEN_MESSAGE,
    "A lender with this name already exists.",
  )
  assert.equal(
    LENDER_NAME_TAKEN_INACTIVE_MESSAGE,
    "A lender with this name already exists but is Inactive. Set it to Active instead of adding a new one.",
  )

  assert.equal(
    activeMatch.isActive
      ? LENDER_EXISTS_PICK_MESSAGE
      : LENDER_EXISTS_INACTIVE_MESSAGE,
    "That lender already exists. Choose it from the list.",
  )
  assert.equal(
    inactiveMatch.isActive
      ? LENDER_EXISTS_PICK_MESSAGE
      : LENDER_EXISTS_INACTIVE_MESSAGE,
    "That lender exists but is Inactive. Reactivate it in Lenders.",
  )
  assert.equal(
    inactiveMatch.isActive
      ? LENDER_NAME_TAKEN_MESSAGE
      : LENDER_NAME_TAKEN_INACTIVE_MESSAGE,
    "A lender with this name already exists but is Inactive. Set it to Active instead of adding a new one.",
  )
})
