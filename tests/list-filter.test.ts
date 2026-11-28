import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import test from "node:test"

import { filterRows, matchesQuery, rowText } from "../src/lib/list-filter.ts"

const rows = [
  { id: "1", lender: "Alpha Bank", outstanding: 10, active: true },
  { id: "2", lender: "Beta Fund", outstanding: 20, active: false },
  { id: "3", lender: "Gamma", outstanding: 0, active: true, notes: { private: "skip" } },
]

test("matchesQuery treats a blank query as match-all and compares case-insensitively", () => {
  assert.equal(matchesQuery("", "Anything"), true)
  assert.equal(matchesQuery("   ", "Anything"), true)
  assert.equal(matchesQuery("alp", "Alpha Bank"), true)
  assert.equal(matchesQuery("ALP", "alpha bank"), true)
  assert.equal(matchesQuery("fund", "Alpha Bank"), false)
})

test("rowText joins primitive fields and skips nested values", () => {
  assert.equal(
    rowText({ lender: "Alpha Bank", outstanding: 10, active: true }),
    "Alpha Bank 10 true",
  )
  assert.equal(rowText({ lender: "Gamma", notes: { private: "skip" }, tags: ["a"] }), "Gamma")
  assert.equal(rowText({ lender: "X", note: null, missing: undefined }), "X")
  assert.equal(rowText({ outstanding: 0, closed: false }), "0 false")
})

test("filterRows keeps query and facet behaviour used by the loans list", () => {
  const text = (row: (typeof rows)[number]) => row.lender
  const facet = (row: (typeof rows)[number]) => (row.active ? "active" : "closed")

  assert.deepEqual(
    filterRows(rows, "", text).map((row) => row.id),
    ["1", "2", "3"],
  )
  assert.deepEqual(
    filterRows(rows, "  fund ", text).map((row) => row.id),
    ["2"],
  )
  assert.deepEqual(
    filterRows(rows, "bank", text, "all", facet).map((row) => row.id),
    ["1"],
  )
  assert.deepEqual(
    filterRows(rows, "", text, "active", facet).map((row) => row.id),
    ["1", "3"],
  )
  assert.deepEqual(
    filterRows(rows, "gamma", text, "closed", facet).map((row) => row.id),
    [],
  )
  // A filter value with no facet function does not drop rows on its own.
  assert.deepEqual(
    filterRows(rows, "", text, "active").map((row) => row.id),
    ["1", "2", "3"],
  )
})

const srcRoot = path.resolve("src")

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(full, out)
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full)
  }
  return out
}

function moduleDirective(source: string): "client" | "server" | "none" {
  let index = 0
  const text = source.replace(/^\uFEFF/, "")
  while (index < text.length) {
    if (text.startsWith("//", index)) {
      const newline = text.indexOf("\n", index)
      index = newline === -1 ? text.length : newline + 1
      continue
    }
    if (text.startsWith("/*", index)) {
      const end = text.indexOf("*/", index + 2)
      index = end === -1 ? text.length : end + 2
      continue
    }
    if (/\s/.test(text[index] ?? "")) {
      index += 1
      continue
    }
    break
  }
  const rest = text.slice(index)
  if (/^["']use client["']/.test(rest)) return "client"
  if (/^["']use server["']/.test(rest)) return "server"
  return "none"
}

function resolveModule(fromRel: string, specifier: string): string | null {
  let target: string | null = null
  if (specifier.startsWith("@/")) target = specifier.slice(2)
  else if (specifier.startsWith(".")) {
    target = path.posix.normalize(path.posix.join(path.posix.dirname(fromRel), specifier))
  }
  if (!target) return null
  const candidates = [
    target,
    `${target}.ts`,
    `${target}.tsx`,
    `${target}/index.ts`,
    `${target}/index.tsx`,
  ]
  for (const candidate of candidates) {
    if (fs.existsSync(path.join(srcRoot, candidate))) return candidate
  }
  return null
}

type ImportedName = { name: string; typeOnly: boolean }

function importedNames(clause: string): ImportedName[] {
  const names: ImportedName[] = []
  const brace = clause.match(/\{([\s\S]*)\}/)
  const defaultName = clause.replace(/\{[\s\S]*\}/, "").replace(/,/g, "").trim()
  if (defaultName && defaultName !== "*") names.push({ name: defaultName, typeOnly: false })
  if (clause.trim().startsWith("*")) names.push({ name: clause.trim(), typeOnly: false })
  if (!brace) return names
  for (const part of brace[1].split(",")) {
    const piece = part.trim()
    if (!piece) continue
    const typeOnly = piece.startsWith("type ")
    const name = piece.replace(/^type\s+/, "").split(/\s+as\s+/)[0].trim()
    if (name) names.push({ name, typeOnly })
  }
  return names
}

function runtimeClientImports(rel: string): string[] {
  const source = fs.readFileSync(path.join(srcRoot, rel), "utf8")
  if (moduleDirective(source) === "client") return []
  const found: string[] = []
  const importRe = /import\s+(type\s+)?([\s\S]*?)\s+from\s+["']([^"']+)["']/g
  for (const match of source.matchAll(importRe)) {
    if (match[1]) continue
    const resolved = resolveModule(rel, match[3])
    if (!resolved) continue
    const targetSource = fs.readFileSync(path.join(srcRoot, resolved), "utf8")
    if (moduleDirective(targetSource) !== "client") continue
    for (const item of importedNames(match[2])) {
      if (item.typeOnly) continue
      // React components imported for rendering are the supported server/client boundary.
      if (/^[A-Z]/.test(item.name)) continue
      found.push(`${rel} imports ${item.name} from ${resolved}`)
    }
  }
  return found
}

test("list-filter has no use client directive", () => {
  const source = fs.readFileSync(path.join(srcRoot, "lib/list-filter.ts"), "utf8")
  assert.equal(moduleDirective(source), "none")
  assert.equal(source.includes("use client"), false)
})

test("loans-data imports filterRows from the server-safe module and from no client module", () => {
  const rel = "lib/loans-data.ts"
  const source = fs.readFileSync(path.join(srcRoot, rel), "utf8")
  assert.match(source, /import\s+\{\s*filterRows\s*\}\s+from\s+"@\/lib\/list-filter"/)
  assert.doesNotMatch(source, /from\s+"@\/components\/list-search"/)

  const importRe = /import\s+(type\s+)?([\s\S]*?)\s+from\s+["']([^"']+)["']/g
  for (const match of source.matchAll(importRe)) {
    const resolved = resolveModule(rel, match[3])
    assert.ok(resolved, `unresolved import ${match[3]}`)
    const targetSource = fs.readFileSync(path.join(srcRoot, resolved), "utf8")
    assert.notEqual(
      moduleDirective(targetSource),
      "client",
      `${rel} imports ${match[3]}, which is a client module`,
    )
  }

  assert.deepEqual(runtimeClientImports(rel), [])
})

test("server modules do not call a client-module function", () => {
  const violations = walk(srcRoot)
    .map((file) => path.relative(srcRoot, file).split(path.sep).join("/"))
    .flatMap((rel) => runtimeClientImports(rel))
  assert.deepEqual(violations, [])
})
