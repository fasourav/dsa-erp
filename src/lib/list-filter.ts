export function matchesQuery(query: string, text: string): boolean {
  const needle = query.trim().toLowerCase()
  if (!needle) return true
  return text.toLowerCase().includes(needle)
}

export function rowText(row: object): string {
  return Object.values(row)
    .flatMap((value) => {
      if (
        typeof value === "string" ||
        typeof value === "number" ||
        typeof value === "boolean"
      ) {
        return [String(value)]
      }
      return []
    })
    .join(" ")
}

export function filterRows<T extends object>(
  rows: readonly T[],
  query: string,
  text: (row: T) => string,
  filter = "all",
  facet?: (row: T) => string,
): T[] {
  return rows.filter((row) => {
    if (filter !== "all" && facet && facet(row) !== filter) return false
    return matchesQuery(query, text(row))
  })
}
