-- Loans in Financial Reports and Dashboard (Phase 1).
-- Requires 20261125090100_loans_module.sql.
-- Zero-loan parity: with 0 loan rows, P&L, Cash Flow, Balance Sheet, and
-- Dashboard outputs stay identical to 9a316e3.

-- 1. Cash profit (used by dashboard_components).
create or replace function private.report_profit(p_from date, p_to date)
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  with vendor as (
    select
      vp.amount,
      case
        when po.id is null then true
        else po.project_id is not null
      end as project_linked,
      case
        when btrim(coalesce(cat.name, '')) <> '' then cat.name
        else po.work_type
      end as work_type,
      case
        when po.id is not null and po.project_id is null then
          coalesce(
            office.report_group,
            private.report_office_group(
              case
                when btrim(coalesce(po.work_type, '')) <> '' then po.work_type
                else 'Operational'
              end
            )
          )
        else null
      end as office_bucket
    from public.vendor_payments vp
    left join public.vendor_invoices vi on vi.id = vp.vendor_invoice_id
    left join private.vendor_purchase_orders po on po.id = vi.purchase_order_id
    left join public.project_expense_categories cat on cat.id = po.expense_category_id
    left join public.office_expense_categories office on office.id = po.office_expense_category_id
    where vp.paid_on between p_from and p_to
  ),
  operational as (
    select
      oe.amount,
      oe.project_id,
      private.report_cost_group(null, oe.category, dept.name) as bucket
    from public.operational_expenses oe
    left join public.departments dept on dept.id = oe.department_id
    where oe.expense_date between p_from and p_to
  )
  select jsonb_build_object(
    'revenue', private.report_money((
      select sum(cp.amount)
      from public.client_payments cp
      where cp.paid_on between p_from and p_to
    )),
    'material', private.report_money((
      select sum(v.amount)
      from vendor v
      where v.project_linked
        and private.report_is_material(v.work_type)
    )),
    'subcontractor', private.report_money((
      select sum(v.amount)
      from vendor v
      where v.project_linked
        and not private.report_is_material(v.work_type)
    )),
    'project_overhead', private.report_money((
      select sum(o.amount)
      from operational o
      where o.project_id is not null
    )),
    'operational', private.report_money(
      coalesce((
        select sum(v.amount)
        from vendor v
        where not v.project_linked
          and coalesce(v.office_bucket, 'operational') = 'operational'
      ), 0)
      + coalesce((
        select sum(o.amount)
        from operational o
        where o.project_id is null
          and o.bucket = 'operational'
      ), 0)
    ),
    'marketing', private.report_money(
      coalesce((
        select sum(v.amount)
        from vendor v
        where not v.project_linked
          and v.office_bucket = 'marketing'
      ), 0)
      + coalesce((
        select sum(o.amount)
        from operational o
        where o.project_id is null
          and o.bucket = 'marketing'
      ), 0)
    ),
    'salary', private.report_money(
      coalesce((
        select sum(v.amount)
        from vendor v
        where not v.project_linked
          and v.office_bucket = 'salary'
      ), 0)
      + coalesce((
        select sum(o.amount)
        from operational o
        where o.project_id is null
          and o.bucket = 'salary'
      ), 0)
      + coalesce((
        select sum(bt.amount)
        from public.bank_transactions bt
        where bt.transaction_date between p_from and p_to
          and bt.source_kind = 'payroll'
          and bt.direction = 'outflow'
      ), 0)
    ),
    'admin', private.report_money(
      coalesce((
        select sum(v.amount)
        from vendor v
        where not v.project_linked
          and v.office_bucket = 'admin'
      ), 0)
      + coalesce((
        select sum(o.amount)
        from operational o
        where o.project_id is null
          and o.bucket = 'admin'
      ), 0)
    ),
    'tax', private.report_money((
      select sum(vt.amount)
      from public.vat_tax_payments vt
      where vt.paid_on between p_from and p_to
    )),
    'finance', private.report_money((
      select sum(le.interest_amount)
      from public.loan_entries le
      where le.kind = 'repayment'
        and le.entry_date between p_from and p_to
    ))
  );
$$;

-- 2. Accrual profit (used by financial_report P&L and Retained Earnings).
create or replace function private.report_profit_accrual(p_from date, p_to date)
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  with vendor as (
    select
      vi.amount,
      po.project_id is not null as project_linked,
      case
        when btrim(coalesce(cat.name, '')) <> '' then cat.name
        else po.work_type
      end as work_type,
      case
        when po.project_id is null then
          coalesce(
            office.report_group,
            private.report_office_group(
              case
                when btrim(coalesce(po.work_type, '')) <> '' then po.work_type
                else 'Operational'
              end
            )
          )
        else null
      end as office_bucket
    from public.vendor_invoices vi
    join private.vendor_purchase_orders po on po.id = vi.purchase_order_id
    left join public.project_expense_categories cat on cat.id = po.expense_category_id
    left join public.office_expense_categories office on office.id = po.office_expense_category_id
    where vi.status is distinct from 'void'
      and coalesce(vi.issued_on, vi.created_at::date) between p_from and p_to
  ),
  operational as (
    select
      oe.amount,
      oe.project_id,
      private.report_cost_group(null, oe.category, dept.name) as bucket
    from public.operational_expenses oe
    left join public.departments dept on dept.id = oe.department_id
    where oe.expense_date between p_from and p_to
  )
  select jsonb_build_object(
    'revenue', private.report_money((
      select sum(ci.amount)
      from public.client_invoices ci
      where ci.status is distinct from 'void'
        and coalesce(ci.issued_on, ci.created_at::date) between p_from and p_to
    )),
    'material', private.report_money((
      select sum(v.amount) from vendor v
      where v.project_linked and private.report_is_material(v.work_type)
    )),
    'subcontractor', private.report_money((
      select sum(v.amount) from vendor v
      where v.project_linked and not private.report_is_material(v.work_type)
    )),
    'project_overhead', private.report_money((
      select sum(o.amount) from operational o where o.project_id is not null
    )),
    'operational', private.report_money(
      coalesce((
        select sum(v.amount) from vendor v
        where not v.project_linked
          and coalesce(v.office_bucket, 'operational') = 'operational'
      ), 0)
      + coalesce((
        select sum(o.amount) from operational o
        where o.project_id is null and o.bucket = 'operational'
      ), 0)
    ),
    'marketing', private.report_money(
      coalesce((
        select sum(v.amount) from vendor v
        where not v.project_linked and v.office_bucket = 'marketing'
      ), 0)
      + coalesce((
        select sum(o.amount) from operational o
        where o.project_id is null and o.bucket = 'marketing'
      ), 0)
    ),
    'salary', private.report_money(
      coalesce((
        select sum(v.amount) from vendor v
        where not v.project_linked and v.office_bucket = 'salary'
      ), 0)
      + coalesce((
        select sum(o.amount) from operational o
        where o.project_id is null and o.bucket = 'salary'
      ), 0)
      + coalesce((
        select sum(bt.amount)
        from public.bank_transactions bt
        where bt.transaction_date between p_from and p_to
          and bt.source_kind = 'payroll'
          and bt.direction = 'outflow'
      ), 0)
    ),
    'admin', private.report_money(
      coalesce((
        select sum(v.amount) from vendor v
        where not v.project_linked and v.office_bucket = 'admin'
      ), 0)
      + coalesce((
        select sum(o.amount) from operational o
        where o.project_id is null and o.bucket = 'admin'
      ), 0)
    ),
    'tax', private.report_money((
      select sum(vt.amount)
      from public.vat_tax_payments vt
      where vt.paid_on between p_from and p_to
    )),
    'depreciation', private.report_money(
      private.report_accumulated_depreciation(p_to)
      - case
          when p_from <= date '0001-01-02' then 0
          else private.report_accumulated_depreciation(p_from - 1)
        end
    ),
    'finance', private.report_money((
      select sum(le.interest_amount)
      from public.loan_entries le
      where le.kind = 'repayment'
        and le.entry_date between p_from and p_to
    ))
  );
$$;

-- 3. Financial report (P&L Finance Cost, Cash Flow loan lines, Balance Sheet Loans Payable & Retained Earnings).
CREATE OR REPLACE FUNCTION public.financial_report(p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_owner boolean := private.is_owner();
  v_financial boolean := private.sees_financials();
  v_books boolean;
  v_bank boolean;
  v_ar boolean;
  v_ap boolean;
  v_assets boolean;
  v_projects boolean;
  v_loans boolean;
  v_profit jsonb;
  v_revenue numeric;
  v_material numeric;
  v_subcontractor numeric;
  v_overhead numeric;
  v_operational numeric;
  v_marketing numeric;
  v_salary numeric;
  v_admin numeric;
  v_tax numeric;
  v_project_expense numeric;
  v_admin_expense numeric;
  v_gross numeric;
  v_net numeric;
  v_launch date;
  v_cash numeric;
  v_opening numeric;
  v_closing numeric;
  v_ar_total numeric := 0;
  v_ap_total numeric := 0;
  v_asset_total numeric := 0;
  v_deposits numeric := 0;
  v_withdrawals numeric := 0;
  v_equity numeric := 0;
  v_asset_sum numeric := 0;
  v_liability_sum numeric := 0;
  v_lines jsonb := '[]'::jsonb;
  v_signed numeric;
  v_label text;
  v_result jsonb;
  v_depreciation numeric := 0;
  v_finance numeric := 0;
  v_loan_principal numeric := 0;
  v_loan_interest numeric := 0;
  v_loans_payable numeric := 0;
  v_ar_net numeric := 0;
  v_ar_adv numeric := 0;
  v_ap_adv numeric := 0;
  v_ap_net numeric := 0;
  v_asset_cost numeric := 0;
  v_other numeric := 0;
  v_capital numeric := 0;
begin
  if auth.uid() is null or p_from is null or p_to is null or p_from > p_to then
    return jsonb_build_object('allowed', false);
  end if;

  if not v_owner and not v_financial then
    return jsonb_build_object('allowed', false);
  end if;

  v_books := v_owner or (
    private.can('income', 'view')
    and private.can('client_invoices', 'view')
    and private.can('vendor_payments', 'view')
    and private.can('purchase_orders', 'view')
    and private.can('expenses', 'view')
    and private.can('vat_tax', 'view')
    and private.can('banking', 'view')
  );
  v_bank := v_owner or private.can('banking', 'view');
  v_ar := v_owner or private.can('accounts_receivable', 'view') or private.can('client_invoices', 'view');
  v_ap := v_owner or private.can('accounts_payable', 'view') or private.can('purchase_orders', 'view');
  v_assets := v_owner or private.can('assets', 'view');
  v_projects := v_owner or (private.can('projects', 'view') and private.can('clients', 'view'));
  v_loans := v_owner or private.can('loans', 'view');

  v_result := jsonb_build_object(
    'allowed', true,
    'from', p_from,
    'to', p_to
  );

  if v_books then
    v_profit := private.report_profit_accrual(p_from, p_to);
    v_revenue := (v_profit->>'revenue')::numeric;
    v_material := (v_profit->>'material')::numeric;
    v_subcontractor := (v_profit->>'subcontractor')::numeric;
    v_overhead := (v_profit->>'project_overhead')::numeric;
    v_operational := (v_profit->>'operational')::numeric;
    v_marketing := (v_profit->>'marketing')::numeric;
    v_salary := (v_profit->>'salary')::numeric;
    v_admin := (v_profit->>'admin')::numeric;
    v_tax := (v_profit->>'tax')::numeric;
    v_depreciation := (v_profit->>'depreciation')::numeric;
    v_finance := coalesce((v_profit->>'finance')::numeric, 0);
    v_project_expense := private.report_money(v_material + v_subcontractor + v_overhead);
    v_admin_expense := private.report_money(v_operational + v_marketing + v_salary + v_admin + v_depreciation + v_finance);
    v_gross := private.report_money(v_revenue - v_project_expense - v_tax);
    v_net := private.report_money(v_gross - v_admin_expense);

    v_result := v_result || jsonb_build_object(
      'profit_and_loss', jsonb_build_object(
        'lines', jsonb_build_array(
          jsonb_build_object('label', 'Project Revenue', 'amount', v_revenue, 'emphasis', 'plain'),
          jsonb_build_object('label', 'Material Cost', 'amount', v_material, 'emphasis', 'plain'),
          jsonb_build_object('label', 'Subcontractor Cost', 'amount', v_subcontractor, 'emphasis', 'plain'),
          jsonb_build_object('label', 'Project Overhead', 'amount', v_overhead, 'emphasis', 'plain'),
          jsonb_build_object('label', 'Project Expense', 'amount', v_project_expense, 'emphasis', 'subtotal'),
          jsonb_build_object('label', 'Tax', 'amount', v_tax, 'emphasis', 'plain'),
          jsonb_build_object('label', 'Gross Profit', 'amount', v_gross, 'emphasis', 'total'),
          jsonb_build_object('label', 'Operational Expense', 'amount', v_operational, 'emphasis', 'plain'),
          jsonb_build_object('label', 'Marketing', 'amount', v_marketing, 'emphasis', 'plain'),
          jsonb_build_object('label', 'Salaries', 'amount', v_salary, 'emphasis', 'plain'),
          jsonb_build_object('label', 'Depreciation', 'amount', v_depreciation, 'emphasis', 'plain')
        )
        || case
             when v_finance <> 0 then jsonb_build_array(
               jsonb_build_object('label', 'Finance Cost', 'amount', v_finance, 'emphasis', 'plain')
             )
             else '[]'::jsonb
           end
        || jsonb_build_array(
          jsonb_build_object('label', 'Admin Expense', 'amount', v_admin_expense, 'emphasis', 'subtotal'),
          jsonb_build_object('label', 'Net Profit', 'amount', v_net, 'emphasis', 'total')
        )
      )
    );
  else
    v_result := v_result || jsonb_build_object('profit_and_loss', null);
  end if;

  if v_bank then
    select coalesce(sum(opening_balance), 0) into v_opening from public.bank_accounts;
    v_opening := private.report_money(v_opening + coalesce((
      select sum(case when direction = 'inflow' then amount else -amount end)
      from public.bank_transactions
      where transaction_date < p_from
    ), 0));
    v_closing := private.report_money((
      select coalesce(sum(opening_balance), 0) from public.bank_accounts
    ) + coalesce((
      select sum(case when direction = 'inflow' then amount else -amount end)
      from public.bank_transactions
      where transaction_date <= p_to
    ), 0));

    v_lines := '[]'::jsonb;
    v_lines := v_lines || jsonb_build_array(
      jsonb_build_object('label', 'Opening Cash', 'amount', v_opening, 'emphasis', 'plain')
    );

    for v_signed, v_label in
      select
        private.report_money(sum(case when bt.direction = 'inflow' then bt.amount else -bt.amount end)),
        case
          when bt.source_kind = 'project_income' then 'Client Collections'
          when bt.source_kind = 'vendor_expense' and bt.project_id is null then 'Operational Expenses'
          when bt.source_kind = 'vendor_expense' then 'Vendor Payments'
          when bt.source_kind = 'operational_expense' then 'Operational Expenses'
          when bt.source_kind = 'vat_tax' then 'Tax Payments'
          when bt.source_kind = 'payroll' then 'Payroll'
          when bt.source_kind = 'deposit' then 'Owner Deposits'
          when bt.source_kind = 'withdrawal' then 'Owner Withdrawals'
          when bt.source_kind = 'transfer' then 'Internal Transfers'
          when bt.source_kind = 'loan_received' then 'Loans Received'
          else 'Other'
        end
      from public.bank_transactions bt
      where bt.transaction_date between p_from and p_to
        and bt.source_kind <> 'loan_repayment'::public.bank_source_kind
      group by 2
      order by 2
    loop
      v_lines := v_lines || jsonb_build_array(
        jsonb_build_object('label', v_label, 'amount', v_signed, 'emphasis', 'plain')
      );
    end loop;

    select
      private.report_money(sum(le.principal_amount)),
      private.report_money(sum(le.interest_amount))
    into v_loan_principal, v_loan_interest
    from public.loan_entries le
    where le.kind = 'repayment'
      and le.entry_date between p_from and p_to;

    if v_loan_principal <> 0 then
      v_lines := v_lines || jsonb_build_array(
        jsonb_build_object('label', 'Loan Principal Repaid', 'amount', -v_loan_principal, 'emphasis', 'plain')
      );
    end if;

    if v_loan_interest <> 0 then
      v_lines := v_lines || jsonb_build_array(
        jsonb_build_object('label', 'Loan Interest Paid', 'amount', -v_loan_interest, 'emphasis', 'plain')
      );
    end if;

    v_lines := v_lines || jsonb_build_array(
      jsonb_build_object('label', 'Net Change In Cash', 'amount', private.report_money(v_closing - v_opening), 'emphasis', 'subtotal'),
      jsonb_build_object('label', 'Closing Cash', 'amount', v_closing, 'emphasis', 'total')
    );
    v_result := v_result || jsonb_build_object('cash_flow', jsonb_build_object('lines', v_lines));
  else
    v_result := v_result || jsonb_build_object('cash_flow', null);
  end if;

  if v_ar or v_ap or v_assets or v_bank or v_books then
    -- Accrual balance sheet as of p_to. Assets = Cash + net receivables + fixed
    -- assets (cost less depreciation). Liabilities = net payables (vendor bills
    -- less vendor payments) plus customer advances plus loans payable. Equity =
    -- opening capital + assets added + owner deposits - withdrawals + other bank
    -- movements + retained earnings (accrual net profit from the start of the books).
    v_lines := '[]'::jsonb;
    v_asset_sum := 0;
    v_liability_sum := 0;
    v_equity := 0;

    v_loans_payable := private.report_money(coalesce((
      select sum(case when le.kind = 'disbursement' then le.principal_amount else -le.principal_amount end)
      from public.loan_entries le
      where le.entry_date <= p_to
    ), 0));

    if v_bank then
      v_cash := private.report_money((
        select coalesce(sum(opening_balance), 0) from public.bank_accounts
      ) + coalesce((
        select sum(case when direction = 'inflow' then amount else -amount end)
        from public.bank_transactions
        where transaction_date <= p_to
      ), 0));
      v_asset_sum := v_asset_sum + v_cash;
      v_lines := v_lines || jsonb_build_array(
        jsonb_build_object('label', 'Cash And Bank', 'amount', v_cash, 'emphasis', 'plain')
      );
    end if;

    if v_ar then
      v_ar_net := private.report_money(
        coalesce((
          select sum(ci.amount)
          from public.client_invoices ci
          where ci.status is distinct from 'void'
            and coalesce(ci.issued_on, ci.created_at::date) <= p_to
        ), 0)
        - coalesce((
          select sum(cp.amount)
          from public.client_payments cp
          where cp.paid_on <= p_to
        ), 0)
      );
      v_ar_total := private.report_ar_open(p_to);
      v_ar_adv := greatest(v_ar_total - v_ar_net, 0);
      v_asset_sum := v_asset_sum + v_ar_total;
      v_lines := v_lines || jsonb_build_array(
        jsonb_build_object('label', 'Accounts Receivable', 'amount', v_ar_total, 'emphasis', 'plain')
      );
    end if;

    if v_ap then
      v_ap_net := private.report_money(
        coalesce((
          select sum(vi.amount)
          from public.vendor_invoices vi
          where vi.status is distinct from 'void'
            and coalesce(vi.issued_on, vi.created_at::date) <= p_to
        ), 0)
        - coalesce((
          select sum(vp.amount)
          from public.vendor_payments vp
          where vp.paid_on <= p_to
        ), 0)
      );
      v_ap_total := private.report_ap_open(p_to);
      v_ap_adv := greatest(v_ap_total - v_ap_net, 0);
      if v_ap_adv > 0 then
        v_asset_sum := v_asset_sum + v_ap_adv;
        v_lines := v_lines || jsonb_build_array(
          jsonb_build_object('label', 'Vendor Advances', 'amount', v_ap_adv, 'emphasis', 'plain')
        );
      end if;
    end if;

    if v_assets then
      select
        private.report_money(coalesce(sum(coalesce(a.total_cost, a.unit_cost * a.quantity)), 0))
      into v_asset_cost
      from public.assets a
      where a.purchase_date <= p_to;
      v_asset_total := private.report_money(v_asset_cost - private.report_accumulated_depreciation(p_to));
      v_asset_sum := v_asset_sum + v_asset_total;
      v_lines := v_lines || jsonb_build_array(
        jsonb_build_object('label', 'Fixed Assets', 'amount', v_asset_total, 'emphasis', 'plain')
      );
    end if;

    v_lines := v_lines || jsonb_build_array(
      jsonb_build_object('label', 'Total Assets', 'amount', private.report_money(v_asset_sum), 'emphasis', 'total')
    );

    if v_ap or v_ar or (v_loans_payable <> 0 and (v_bank or v_loans)) then
      if v_ap then
        v_liability_sum := v_liability_sum + v_ap_total;
        v_lines := v_lines || jsonb_build_array(
          jsonb_build_object('label', 'Accounts Payable', 'amount', v_ap_total, 'emphasis', 'plain')
        );
      end if;
      if v_ar and v_ar_adv > 0 then
        v_liability_sum := v_liability_sum + v_ar_adv;
        v_lines := v_lines || jsonb_build_array(
          jsonb_build_object('label', 'Customer Advances', 'amount', v_ar_adv, 'emphasis', 'plain')
        );
      end if;
      if v_loans_payable <> 0 and (v_bank or v_loans) then
        v_liability_sum := v_liability_sum + v_loans_payable;
        v_lines := v_lines || jsonb_build_array(
          jsonb_build_object('label', 'Loans Payable', 'amount', v_loans_payable, 'emphasis', 'plain')
        );
      end if;
      v_lines := v_lines || jsonb_build_array(
        jsonb_build_object('label', 'Total Liabilities', 'amount', private.report_money(v_liability_sum), 'emphasis', 'total')
      );
    end if;

    if v_bank then
      select coalesce(sum(opening_balance), 0) into v_capital from public.bank_accounts;
      v_capital := private.report_money(v_capital);
      select private.report_money(sum(case when direction = 'inflow' then amount else -amount end))
      into v_deposits
      from public.bank_transactions
      where transaction_date <= p_to
        and source_kind = 'deposit';
      select private.report_money(sum(case when direction = 'inflow' then amount else -amount end))
      into v_withdrawals
      from public.bank_transactions
      where transaction_date <= p_to
        and source_kind = 'withdrawal';
      select private.report_money(sum(case when direction = 'inflow' then amount else -amount end))
      into v_other
      from public.bank_transactions
      where transaction_date <= p_to
        and source_kind in ('other', 'transfer');
      v_deposits := coalesce(v_deposits, 0);
      v_withdrawals := coalesce(v_withdrawals, 0);
      v_other := coalesce(v_other, 0);
      v_equity := v_capital + v_deposits + v_withdrawals;
      v_lines := v_lines || jsonb_build_array(
        jsonb_build_object('label', 'Opening Capital', 'amount', v_capital, 'emphasis', 'plain'),
        jsonb_build_object('label', 'Owner Deposits', 'amount', v_deposits, 'emphasis', 'plain'),
        jsonb_build_object('label', 'Owner Withdrawals', 'amount', v_withdrawals, 'emphasis', 'plain')
      );
      if v_other <> 0 then
        v_equity := v_equity + v_other;
        v_lines := v_lines || jsonb_build_array(
          jsonb_build_object('label', 'Other Bank Adjustments', 'amount', v_other, 'emphasis', 'plain')
        );
      end if;
    end if;

    if v_assets then
      v_equity := v_equity + v_asset_cost;
      v_lines := v_lines || jsonb_build_array(
        jsonb_build_object('label', 'Assets Added', 'amount', v_asset_cost, 'emphasis', 'plain')
      );
    end if;

    if v_books then
      v_profit := private.report_profit_accrual(date '0001-01-01', p_to);
      v_net := private.report_money(
        (v_profit->>'revenue')::numeric
        - (v_profit->>'material')::numeric
        - (v_profit->>'subcontractor')::numeric
        - (v_profit->>'project_overhead')::numeric
        - (v_profit->>'tax')::numeric
        - (v_profit->>'operational')::numeric
        - (v_profit->>'marketing')::numeric
        - (v_profit->>'salary')::numeric
        - (v_profit->>'admin')::numeric
        - (v_profit->>'depreciation')::numeric
        - coalesce((v_profit->>'finance')::numeric, 0)
      );
      v_equity := v_equity + v_net;
      v_lines := v_lines || jsonb_build_array(
        jsonb_build_object('label', 'Retained Earnings', 'amount', v_net, 'emphasis', 'plain')
      );
    end if;

    if v_books or v_bank then
      v_lines := v_lines || jsonb_build_array(
        jsonb_build_object('label', 'Total Equity', 'amount', private.report_money(v_equity), 'emphasis', 'total')
      );
    end if;

    if v_bank and v_ar and v_assets and v_ap and v_books then
      v_lines := v_lines || jsonb_build_array(
        jsonb_build_object(
          'label', 'Difference',
          'amount', private.report_money(v_asset_sum - v_liability_sum - v_equity),
          'emphasis', 'plain'
        )
      );
    end if;

    v_result := v_result || jsonb_build_object(
      'balance_sheet', jsonb_build_object(
        'lines', v_lines,
        'partial', not (v_bank and v_ar and v_assets and v_ap and v_books)
      )
    );
  else
    v_result := v_result || jsonb_build_object('balance_sheet', null);
  end if;

  if v_ar then
    v_result := v_result || jsonb_build_object('ar_aging', private.report_ar_aging(p_to));
  else
    v_result := v_result || jsonb_build_object('ar_aging', null);
  end if;

  if v_ap then
    v_result := v_result || jsonb_build_object('ap_aging', private.report_ap_aging(p_to));
  else
    v_result := v_result || jsonb_build_object('ap_aging', null);
  end if;

  if v_books and v_projects then
    v_result := v_result || jsonb_build_object(
      'project_profitability', private.report_project_profit(p_from, p_to)
    );
  else
    v_result := v_result || jsonb_build_object('project_profitability', null);
  end if;

  if v_owner or private.can('vat_tax', 'view') then
    v_result := v_result || jsonb_build_object('tax', private.report_tax(p_from, p_to));
  else
    v_result := v_result || jsonb_build_object('tax', null);
  end if;

  return v_result;
end;
$function$;

-- 4. Dashboard component totals.
create or replace function private.dashboard_components(p_from date, p_to date)
returns jsonb
language plpgsql
stable
security invoker
set search_path = public
as $$
declare
  parts jsonb;
  revenue numeric;
  material numeric;
  subcontractor numeric;
  overhead numeric;
  operational numeric;
  marketing numeric;
  salary numeric;
  admin numeric;
  finance numeric;
  tax numeric;
  project_expense numeric;
  admin_expense numeric;
  total numeric;
  withdrawal numeric;
begin
  if p_from is null or p_to is null or p_from > p_to then
    parts := '{}'::jsonb;
  else
    parts := private.report_profit(p_from, p_to);
  end if;

  revenue := coalesce((parts->>'revenue')::numeric, 0);
  material := coalesce((parts->>'material')::numeric, 0);
  subcontractor := coalesce((parts->>'subcontractor')::numeric, 0);
  overhead := coalesce((parts->>'project_overhead')::numeric, 0);
  operational := coalesce((parts->>'operational')::numeric, 0);
  marketing := coalesce((parts->>'marketing')::numeric, 0);
  salary := coalesce((parts->>'salary')::numeric, 0);
  admin := coalesce((parts->>'admin')::numeric, 0);
  finance := coalesce((parts->>'finance')::numeric, 0);
  tax := coalesce((parts->>'tax')::numeric, 0);
  project_expense := material + subcontractor + overhead;
  admin_expense := operational + marketing + salary + admin + finance;
  total := project_expense + tax + admin_expense;

  select coalesce(sum(bt.amount), 0)
  into withdrawal
  from public.bank_transactions bt
  where p_from <= p_to
    and bt.transaction_date between p_from and p_to
    and bt.source_kind = 'withdrawal'
    and bt.direction = 'outflow';

  return jsonb_build_object(
    'revenue', revenue,
    'material', material,
    'subcontractor', subcontractor,
    'project_overhead', overhead,
    'operational', operational,
    'marketing', marketing,
    'salary', salary,
    'finance', finance,
    'admin', admin,
    'tax', tax,
    'project_expense', project_expense,
    'admin_expense', admin_expense,
    'total', total,
    'gross', revenue - project_expense - tax,
    'net', revenue - project_expense - tax - admin_expense,
    'withdrawal', withdrawal
  );
end;
$$;

-- 5. Dashboard scope RPC.
CREATE OR REPLACE FUNCTION public.dashboard_scope(p_year integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_today date := (timezone('Asia/Dhaka', now()))::date;
  v_current integer := extract(year from v_today)::integer;
  v_year integer := p_year;
  v_from date;
  v_to date;
  v_forecast_to date;
  v_prior_from date;
  v_prior_to date;
  v_parts jsonb;
  v_prior jsonb;
  v_forecast jsonb;
  v_revenue numeric;
  v_expense numeric;
  v_gross numeric;
  v_net numeric;
  v_project numeric;
  v_admin numeric;
  v_billed numeric;
  v_paid numeric;
  v_receivables numeric;
  v_payables numeric;
  v_cash numeric;
  v_prev_cash numeric;
  v_prev_month date;
  v_contract numeric;
  v_won integer;
  v_lost integer;
  v_clients integer;
  v_projects integer;
  v_high integer;
  v_low integer;
  v_active integer;
  v_open_leads integer;
  v_lead_value numeric;
  v_backlog integer;
  v_since integer;
  v_launch date;
  v_span_start date;
  v_span_end date;
  v_days integer;
  v_sparks jsonb := '[]'::jsonb;
  v_gross_spark jsonb := '[]'::jsonb;
  v_net_spark jsonb := '[]'::jsonb;
  v_expense_spark jsonb := '[]'::jsonb;
  v_cash_spark jsonb := '[]'::jsonb;
  v_annual jsonb := '[]'::jsonb;
  v_trend jsonb := '[]'::jsonb;
  v_weeks jsonb := '[]'::jsonb;
  v_years jsonb := '[]'::jsonb;
  v_first integer;
  v_cursor integer;
  v_month integer;
  v_last_month integer;
  v_month_start date;
  v_month_end date;
  v_slice jsonb;
  v_week_start date;
  v_week_end date;
  v_offset integer;
  v_label text;
begin
  if auth.uid() is null
    or not private.sees_financials()
    or not private.can('dashboard', 'view')
    or not private.can('projects', 'view')
    or not private.can('leads', 'view')
    or not private.can('clients', 'view')
    or not private.can('vendor_payments', 'view')
    or not private.can('purchase_orders', 'view')
    or not private.can('expenses', 'view')
    or not private.can('vat_tax', 'view')
    or not private.can('banking', 'view')
    or not private.can('client_invoices', 'view')
    or not private.can('accounts_receivable', 'view')
    or not private.can('accounts_payable', 'view')
    or not private.can('income', 'view')
    or not private.can('backlog', 'view')
  then
    return null;
  end if;

  if v_year is not null and (v_year < 2021 or v_year > v_current) then
    v_year := v_current;
  end if;

  if v_year is null then
    v_from := date '0001-01-01';
    v_to := v_today;
    v_forecast_to := date '9999-12-31';
  else
    v_from := make_date(v_year, 1, 1);
    v_to := case when v_year = v_current then v_today else make_date(v_year, 12, 31) end;
    v_forecast_to := make_date(v_year, 12, 31);
  end if;

  v_parts := private.dashboard_components(v_from, v_to);
  v_forecast := private.dashboard_components(v_from, v_forecast_to);
  v_revenue := (v_parts->>'revenue')::numeric;
  v_expense := (v_parts->>'total')::numeric;
  v_gross := (v_parts->>'gross')::numeric;
  v_net := (v_parts->>'net')::numeric;
  v_project := (v_parts->>'project_expense')::numeric;
  v_admin := (v_parts->>'admin_expense')::numeric;

  if v_year is null then
    v_prior := null;
  else
    if v_year = v_current then
      v_prior_from := make_date(v_year - 1, 1, 1);
      v_prior_to := (v_today - interval '1 year')::date;
    else
      v_prior_from := make_date(v_year - 1, 1, 1);
      v_prior_to := make_date(v_year - 1, 12, 31);
    end if;
    v_prior := private.dashboard_components(v_prior_from, v_prior_to);
  end if;

  if v_year is null then
    select coalesce(sum(ci.amount), 0)
    into v_billed
    from public.client_invoices ci
    join public.projects p on p.id = ci.project_id
    join public.clients c on c.id = ci.client_id
    where ci.status is distinct from 'void';

    select coalesce(sum(cp.amount), 0)
    into v_paid
    from public.client_payments cp
    join public.client_invoices ci on ci.id = cp.client_invoice_id
    join public.projects p on p.id = ci.project_id
    join public.clients c on c.id = ci.client_id
    where ci.status is distinct from 'void';
  else
    select coalesce(sum(ci.amount), 0)
    into v_billed
    from public.client_invoices ci
    join public.projects p on p.id = ci.project_id
    join public.clients c on c.id = ci.client_id
    where ci.status is distinct from 'void'
      and ci.issued_on between v_from and v_to;

    select coalesce(sum(cp.amount), 0)
    into v_paid
    from public.client_payments cp
    join public.client_invoices ci on ci.id = cp.client_invoice_id
    join public.projects p on p.id = ci.project_id
    join public.clients c on c.id = ci.client_id
    where ci.status is distinct from 'void'
      and cp.paid_on between v_from and v_to;
  end if;

  if v_year is null or v_year = v_current then
    v_receivables := private.report_ar_open(v_today);

    v_payables := private.report_ap_open(v_today);
  else
    v_receivables := private.report_ar_open(v_to);

    v_payables := private.report_ap_open(v_to);
  end if;

  v_cash := private.dashboard_cash(v_to);
  v_prev_month := (date_trunc('month', v_to)::date - 1);
  v_prev_cash := private.dashboard_cash(v_prev_month);

  select coalesce(min(case
    when year between 1990 and 2200 then year
    when started_on is not null then extract(year from started_on)::integer
    else null
  end), v_current)
  into v_first
  from public.projects;

  if v_first > 2021 then
    v_first := 2021;
  end if;

  for v_cursor in reverse v_current..2021 loop
    v_years := v_years || to_jsonb(v_cursor);
  end loop;

  if v_year is null then
    for v_cursor in v_first..v_current loop
      v_slice := private.dashboard_components(
        make_date(v_cursor, 1, 1),
        case when v_cursor = v_current then v_today else make_date(v_cursor, 12, 31) end
      );
      v_label := v_cursor::text;
      v_sparks := v_sparks || jsonb_build_array(jsonb_build_object('label', v_label, 'value', (v_slice->>'revenue')::numeric));
      v_gross_spark := v_gross_spark || jsonb_build_array(jsonb_build_object('label', v_label, 'value', (v_slice->>'gross')::numeric));
      v_net_spark := v_net_spark || jsonb_build_array(jsonb_build_object('label', v_label, 'value', (v_slice->>'net')::numeric));
      v_expense_spark := v_expense_spark || jsonb_build_array(jsonb_build_object('label', v_label, 'value', (v_slice->>'total')::numeric));
      v_cash_spark := v_cash_spark || jsonb_build_array(jsonb_build_object(
        'label', v_label,
        'value', private.dashboard_cash(case when v_cursor = v_current then v_today else make_date(v_cursor, 12, 31) end)
      ));
      v_annual := v_annual || jsonb_build_array(jsonb_build_object(
        'label', 'FY' || v_cursor::text,
        'gross_profit', (v_slice->>'gross')::numeric
      ));
      select count(*) into v_projects
      from public.projects p
      where (p.year between 1990 and 2200 and p.year = v_cursor)
        or (p.year is null and extract(year from p.started_on)::integer = v_cursor);
      v_trend := v_trend || jsonb_build_array(jsonb_build_object('label', v_label, 'count', v_projects));
    end loop;
  else
    v_last_month := extract(month from v_to)::integer;
    for v_month in 1..v_last_month loop
      v_month_start := make_date(v_year, v_month, 1);
      v_month_end := (v_month_start + interval '1 month' - interval '1 day')::date;
      if v_month_end > v_to then
        v_month_end := v_to;
      end if;
      v_slice := private.dashboard_components(v_month_start, v_month_end);
      v_label := to_char(v_month_start, 'Mon');
      v_sparks := v_sparks || jsonb_build_array(jsonb_build_object('label', v_label, 'value', (v_slice->>'revenue')::numeric));
      v_gross_spark := v_gross_spark || jsonb_build_array(jsonb_build_object('label', v_label, 'value', (v_slice->>'gross')::numeric));
      v_net_spark := v_net_spark || jsonb_build_array(jsonb_build_object('label', v_label, 'value', (v_slice->>'net')::numeric));
      v_expense_spark := v_expense_spark || jsonb_build_array(jsonb_build_object('label', v_label, 'value', (v_slice->>'total')::numeric));
      v_cash_spark := v_cash_spark || jsonb_build_array(jsonb_build_object(
        'label', v_label,
        'value', private.dashboard_cash(v_month_end)
      ));
      v_annual := v_annual || jsonb_build_array(jsonb_build_object('label', v_label, 'gross_profit', (v_slice->>'gross')::numeric));
      select count(*) into v_projects
      from public.projects p
      where p.started_on between v_month_start and v_month_end
        and (
          (p.year between 1990 and 2200 and p.year = v_year)
          or (p.year is null and extract(year from p.started_on)::integer = v_year)
          or p.year = v_year
        );
      v_trend := v_trend || jsonb_build_array(jsonb_build_object('label', v_label, 'count', v_projects));
    end loop;
  end if;

  v_week_start := date_trunc('week', v_to)::date;
  v_week_end := v_week_start + 6;
  for v_offset in reverse 11..0 loop
    v_month_start := v_week_start - (v_offset * 7);
    v_month_end := v_month_start + 6;
    v_slice := private.dashboard_components(
      greatest(v_month_start, v_from),
      least(v_month_end, v_to)
    );
    v_weeks := v_weeks || jsonb_build_array(jsonb_build_object(
      'label', 'W' || extract(week from v_month_start)::integer::text,
      'revenue', (v_slice->>'revenue')::numeric,
      'project_expense', (v_slice->>'project_expense')::numeric,
      'admin_expense', (v_slice->>'admin_expense')::numeric,
      'total_expense', (v_slice->>'total')::numeric,
      'net_profit', (v_slice->>'net')::numeric
    ));
  end loop;

  if v_year is null then
    select
      count(*),
      count(*) filter (where p.total_value >= 50000),
      count(*) filter (where p.total_value < 50000),
      count(*) filter (where p.status = 'active'),
      coalesce(sum(p.total_value), 0),
      min(case
        when p.year between 1990 and 2200 then p.year
        else extract(year from p.started_on)::integer
      end)
    into v_projects, v_high, v_low, v_active, v_contract, v_since
    from public.projects p;

    select
      count(*) filter (where coalesce(s.is_open, false)),
      coalesce(sum(l.estimated_value) filter (where coalesce(s.is_open, false)), 0),
      count(*) filter (where l.status = 'won'),
      count(*) filter (where l.status = 'lost')
    into v_open_leads, v_lead_value, v_won, v_lost
    from public.leads l
    left join public.lead_statuses s on s.code = l.status;

    select count(*) into v_clients from public.clients;
    select count(*) into v_backlog from public.project_backlogs;
    select count(*) into v_cursor from public.projects;
  else
    select
      count(*),
      count(*) filter (where p.total_value >= 50000),
      count(*) filter (where p.total_value < 50000),
      count(*) filter (where p.status = 'active'),
      coalesce(sum(p.total_value), 0)
    into v_projects, v_high, v_low, v_active, v_contract
    from public.projects p
    where (p.year between 1990 and 2200 and p.year = v_year)
      or ((p.year is null or p.year not between 1990 and 2200) and extract(year from p.started_on)::integer = v_year);

    v_since := case when v_projects > 0 then v_year else null end;

    select
      count(*) filter (where coalesce(s.is_open, false)),
      coalesce(sum(l.estimated_value) filter (where coalesce(s.is_open, false)), 0),
      count(*) filter (where l.status = 'won'),
      count(*) filter (where l.status = 'lost')
    into v_open_leads, v_lead_value, v_won, v_lost
    from public.leads l
    left join public.lead_statuses s on s.code = l.status
    where l.added_on between v_from and v_to;

    select count(*)
    into v_clients
    from public.clients
    where (created_at at time zone 'Asia/Dhaka')::date between v_from and v_to;

    select count(*)
    into v_backlog
    from public.project_backlogs b
    join public.projects p on p.id = b.project_id
    where (p.year between 1990 and 2200 and p.year = v_year)
      or ((p.year is null or p.year not between 1990 and 2200) and extract(year from p.started_on)::integer = v_year);

    v_cursor := v_projects;
  end if;

  select coalesce(launch_date, date '2021-01-01')
  into v_launch
  from public.company_settings
  where id is true;

  if v_year is null then
    v_span_start := case when v_launch <= v_today then v_launch else v_today end;
    v_span_end := v_today;
  else
    v_span_start := case when v_launch > v_from then v_launch else v_from end;
    v_span_end := v_to;
  end if;

  if v_span_start <= v_span_end then
    v_days := greatest((v_span_end - v_span_start), 1);
  else
    v_days := 0;
  end if;

  return jsonb_build_object(
    'scope_year', v_year,
    'current_year', v_current,
    'years', v_years,
    'annual_first', case when v_year is null then v_first else v_year end,
    'annual_last', case when v_year is null then v_current else v_year end,
    'annual_monthly', v_year is not null,
    'trend_total', v_cursor,
    'cash_balance', v_cash,
    'cash_delta', private.dashboard_delta(v_cash, v_prev_cash),
    'cash_spark', v_cash_spark,
    'receivables', v_receivables,
    'payables', v_payables,
    'forecasted_profit', (v_forecast->>'net')::numeric + v_receivables - v_payables,
    'weeks', v_weeks,
    'week', jsonb_build_object(
      'start', v_week_start,
      'end', v_week_end,
      'number', extract(week from v_week_start)::integer
    ),
    'annual', v_annual,
    'trend', v_trend,
    'performance', jsonb_build_object(
      'project_count', v_projects,
      'since_year', v_since,
      'high_value', v_high,
      'low_value', v_low,
      'active', v_active,
      'open_leads', v_open_leads,
      'clients', v_clients,
      'lead_value', v_lead_value,
      'win_rate', private.dashboard_ratio(v_won, v_won + v_lost),
      'collection_efficiency', private.dashboard_ratio((
        select coalesce(sum(cp.amount), 0)
        from public.client_payments cp
        join public.client_invoices ci on ci.id = cp.client_invoice_id
        join public.projects p on p.id = ci.project_id
        where ci.status is distinct from 'void'
          and (v_year is null
            or (p.year between 1990 and 2200 and p.year = v_year)
            or ((p.year is null or p.year not between 1990 and 2200) and extract(year from p.started_on)::integer = v_year))
      ), v_contract),
      'backlog', v_backlog
    ),
    'tenure', jsonb_build_object(
      'launch', v_launch,
      'span_start', v_span_start,
      'span_end', v_span_end,
      'revenue_per_day', case when v_days = 0 then 0 else round(v_revenue / v_days) end,
      'net_profit_per_day', case when v_days = 0 then 0 else round(v_net / v_days) end
    ),
    'snapshot', jsonb_build_object(
      'year', coalesce(v_year, v_current),
      'revenue', v_revenue,
      'revenue_delta', case when v_prior is null then null else private.dashboard_delta(v_revenue, (v_prior->>'revenue')::numeric) end,
      'gross_profit', v_gross,
      'gross_delta', case when v_prior is null then null else private.dashboard_delta(v_gross, (v_prior->>'gross')::numeric) end,
      'net_profit', v_net,
      'net_delta', case when v_prior is null then null else private.dashboard_delta(v_net, (v_prior->>'net')::numeric) end,
      'total_expense', v_expense,
      'expense_delta', case when v_prior is null then null else private.dashboard_delta(v_expense, (v_prior->>'total')::numeric) end,
      'withdrawal', (v_parts->>'withdrawal')::numeric,
      'material', (v_parts->>'material')::numeric,
      'subcontractor', (v_parts->>'subcontractor')::numeric,
      'project_overhead', (v_parts->>'project_overhead')::numeric,
      'tax', (v_parts->>'tax')::numeric,
      'admin', (v_parts->>'admin')::numeric,
      'operational', (v_parts->>'operational')::numeric,
      'marketing', (v_parts->>'marketing')::numeric,
      'salary', (v_parts->>'salary')::numeric,
      'finance', (v_parts->>'finance')::numeric,
      'project_expense', v_project,
      'collection_rate', private.dashboard_ratio(v_paid, v_billed),
      'expense_ratio', private.dashboard_ratio(v_expense, v_revenue),
      'gross_margin', private.dashboard_ratio(v_gross, v_revenue),
      'net_margin', private.dashboard_ratio(v_net, v_revenue),
      'withdrawal_ratio', private.dashboard_ratio((v_parts->>'withdrawal')::numeric, v_revenue),
      'project_cost_ratio', private.dashboard_ratio(v_project, v_expense),
      'tax_ratio', private.dashboard_ratio((v_parts->>'tax')::numeric, v_revenue),
      'admin_ratio', private.dashboard_ratio(v_admin, v_revenue),
      'revenue_spark', v_sparks,
      'gross_spark', v_gross_spark,
      'net_spark', v_net_spark,
      'expense_spark', v_expense_spark
    )
  );
end;
$function$;

notify pgrst, 'reload schema';
