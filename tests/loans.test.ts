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
  capStartDateMax,
  computeLoanSchedule,
  ENTRY_BEFORE_START_MESSAGE,
  estimatedEmiSplit,
  firstUnfundedRepaymentDate,
  isIsoBefore,
  REPAYMENT_BEFORE_FUNDS_MESSAGE,
  START_AFTER_ENTRY_MESSAGE,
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
