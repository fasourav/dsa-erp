import { LoansView } from "@/app/(app)/accounts/loans/loans-view"
import { ListPager } from "@/components/list-pager"
import {
  defaultLoanSort,
  sortableLoanColumns,
  type LoanColumnId,
} from "@/lib/loans"
import { getLoansPage } from "@/lib/loans-data"
import {
  LIST_PAGE_SIZE,
  pageSizeQueryValue,
  parsePageParams,
  parsePageSize,
  parseSortParams,
  SERVER_PAGE_SIZES,
  sortQueryParams,
} from "@/lib/page-query"
import { requireModule } from "@/lib/permissions"

export const metadata = { title: "Loans" }

export default async function LoansPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  await requireModule("loans")
  const params = await searchParams
  const { page: requestedPage, q } = parsePageParams(params)
  const pageSize = parsePageSize(params.size, SERVER_PAGE_SIZES, LIST_PAGE_SIZE)
  const sort = parseSortParams<LoanColumnId>(
    params,
    sortableLoanColumns,
    defaultLoanSort,
  )
  const sortParams = sortQueryParams(sort, defaultLoanSort)
  const data = await getLoansPage({
    q,
    page: requestedPage,
    pageSize,
    sort,
  })

  return (
    <LoansView
      loans={data.loans}
      lenders={data.lenderOptions}
      activeLoans={data.activeLoans}
      kpis={data.kpis}
      bankAccounts={data.bankAccounts}
      paymentMethods={data.paymentMethods}
      total={data.total}
      page={data.page}
      pageSize={pageSize}
      error={data.error}
      initialQuery={q}
      sort={sort}
      pager={
        <ListPager
          basePath="/accounts/loans"
          page={data.page}
          pageCount={data.pageCount}
          params={{
            q,
            sort: sortParams.sort,
            dir: sortParams.dir,
            size: pageSizeQueryValue(pageSize, LIST_PAGE_SIZE),
          }}
          label="Loans pages"
        />
      }
    />
  )
}
