"use client"

import { Search } from "lucide-react"
import { useId } from "react"

import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"

export { matchesQuery, rowText, filterRows } from "@/lib/list-filter"

export function ListSearch({
  query,
  onQueryChange,
  placeholder,
  filterLabel,
  filter,
  onFilterChange,
  options,
}: {
  query: string
  onQueryChange: (value: string) => void
  placeholder: string
  filterLabel?: string
  filter?: string
  onFilterChange?: (value: string) => void
  options?: readonly { value: string; label: string }[]
}) {
  const searchId = useId()

  return (
    <div className="flex w-full min-w-0 flex-col gap-2 md:flex-row md:items-center md:gap-2.5">
      <Label htmlFor={searchId} className="sr-only">
        Search
      </Label>
      <InputGroup className="w-full min-w-0 md:max-w-sm md:flex-1">
        <InputGroupAddon>
          <Search aria-hidden="true" />
        </InputGroupAddon>
        <InputGroupInput
          id={searchId}
          type="search"
          enterKeyHint="search"
          autoComplete="off"
          value={query}
          placeholder={placeholder}
          onChange={(event) => onQueryChange(event.target.value)}
        />
      </InputGroup>
      {filterLabel && filter && onFilterChange && options ? (
        <div className="flex w-full min-w-0 md:w-auto md:shrink-0">
          <Select
            items={options.map((option) => ({ value: option.value, label: option.label }))}
            value={filter}
            onValueChange={(value) => {
              if (value) onFilterChange(value)
            }}
          >
            <SelectTrigger className="w-full min-w-32 md:w-48" aria-label={filterLabel}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {options.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ) : null}
    </div>
  )
}
