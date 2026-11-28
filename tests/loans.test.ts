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
  isIsoBefore,
  START_AFTER_ENTRY_MESSAGE,
} = await import("../src/lib/loans.ts")

const { dbIssue } = await import("../src/lib/db-errors.ts")
const { bankSourceLabel, isBankSourceKind } = await import("../src/lib/bank.ts")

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
