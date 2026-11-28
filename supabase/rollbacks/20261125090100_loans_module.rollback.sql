-- Rollback for 20261125090100_loans_module.sql
-- Run 20261125090200_loan_reports.rollback.sql first so report and dashboard
-- functions no longer reference public.loan_entries.
-- Refuses to run if any loan, loan entry, or loan bank transaction exists.

begin;

do $$
begin
  if to_regclass('public.loans') is not null then
    if exists (select 1 from public.loans limit 1) then
      raise exception 'Rollback aborted: public.loans is not empty.';
    end if;
  end if;

  if to_regclass('public.loan_entries') is not null then
    if exists (select 1 from public.loan_entries limit 1) then
      raise exception 'Rollback aborted: public.loan_entries is not empty.';
    end if;
  end if;

  if exists (
    select 1
    from public.bank_transactions
    where source_kind::text in ('loan_received', 'loan_repayment')
       or loan_entry_id is not null
    limit 1
  ) then
    raise exception 'Rollback aborted: public.bank_transactions contains loan rows.';
  end if;
end $$;

-- 1. Drop triggers on bank_transactions and the loan tables.
drop trigger if exists bank_transactions_loan_guard on public.bank_transactions;

drop trigger if exists loan_entries_sync_bank on public.loan_entries;
drop trigger if exists loan_entries_guard on public.loan_entries;
drop trigger if exists loan_entries_stamp_created_by on public.loan_entries;
drop trigger if exists loan_entries_date_not_future on public.loan_entries;
drop trigger if exists loan_entries_activity on public.loan_entries;
drop trigger if exists loan_entries_version on public.loan_entries;

drop trigger if exists loans_status_guard on public.loans;
drop trigger if exists loans_stamp_created_by on public.loans;
drop trigger if exists loans_date_not_future on public.loans;
drop trigger if exists loans_activity on public.loans;
drop trigger if exists loans_version on public.loans;

-- 2. Drop loan trigger/guard functions.
drop function if exists public.sync_loan_entry_bank_tx();
drop function if exists private.guard_loan_entry();
drop function if exists private.guard_loan_status();
drop function if exists private.guard_loan_bank_tx();

-- 3. Restore public.bank_transactions_readable (drop + recreate removes loan_entry_id)
--    and drop private.bank_transactions_readable_rows_v2().
drop view if exists public.bank_transactions_readable;

create view public.bank_transactions_readable
with (security_invoker = true) as
select
  id,
  bank_account_id,
  transaction_date,
  created_at,
  direction,
  amount,
  source_kind,
  payment_method,
  project_id,
  notes,
  income_id,
  vendor_payment_id,
  operational_expense_id,
  vat_tax_payment_id,
  payroll_line_id,
  transfer_id
from private.bank_transactions_readable_rows();

alter view public.bank_transactions_readable set (security_invoker = true);

revoke all on public.bank_transactions_readable from public, anon;
grant select on public.bank_transactions_readable to authenticated, service_role;

drop function if exists private.bank_transactions_readable_rows_v2();

-- 4. Detach bank_transactions FK/unique on loan_entry_id, then drop view and tables.
alter table public.bank_transactions
  drop constraint if exists bank_transactions_loan_entry_id_fkey;

alter table public.bank_transactions
  drop constraint if exists bank_transactions_loan_entry_id_key;

drop view if exists public.loan_balances;
drop table if exists public.loan_entries;
drop table if exists public.loans;

-- 5. Restore original bank_tx_link_matches_source and drop loan_entry_id column.
alter table public.bank_transactions
  drop constraint if exists bank_tx_link_matches_source_orig;

alter table public.bank_transactions
  add constraint bank_tx_link_matches_source_orig check (
    (
      source_kind = 'project_income'::public.bank_source_kind
      and direction = 'inflow'::public.bank_flow_direction
      and income_id is not null
      and vendor_payment_id is null
      and operational_expense_id is null
      and vat_tax_payment_id is null
      and payroll_line_id is null
      and transfer_id is null
    )
    or (
      source_kind = 'vendor_expense'::public.bank_source_kind
      and direction = 'outflow'::public.bank_flow_direction
      and vendor_payment_id is not null
      and income_id is null
      and operational_expense_id is null
      and vat_tax_payment_id is null
      and payroll_line_id is null
      and transfer_id is null
    )
    or (
      source_kind = 'operational_expense'::public.bank_source_kind
      and direction = 'outflow'::public.bank_flow_direction
      and operational_expense_id is not null
      and income_id is null
      and vendor_payment_id is null
      and vat_tax_payment_id is null
      and payroll_line_id is null
      and transfer_id is null
    )
    or (
      source_kind = 'vat_tax'::public.bank_source_kind
      and direction = 'outflow'::public.bank_flow_direction
      and vat_tax_payment_id is not null
      and income_id is null
      and vendor_payment_id is null
      and operational_expense_id is null
      and payroll_line_id is null
      and transfer_id is null
    )
    or (
      source_kind = 'other'::public.bank_source_kind
      and income_id is null
      and vendor_payment_id is null
      and operational_expense_id is null
      and vat_tax_payment_id is null
      and payroll_line_id is null
      and transfer_id is null
    )
    or (
      source_kind = 'payroll'::public.bank_source_kind
      and direction = 'outflow'::public.bank_flow_direction
      and payroll_line_id is not null
      and income_id is null
      and vendor_payment_id is null
      and operational_expense_id is null
      and vat_tax_payment_id is null
      and transfer_id is null
    )
    or (
      source_kind = 'transfer'::public.bank_source_kind
      and transfer_id is not null
      and income_id is null
      and vendor_payment_id is null
      and operational_expense_id is null
      and vat_tax_payment_id is null
      and payroll_line_id is null
    )
    or (
      source_kind = 'deposit'::public.bank_source_kind
      and direction = 'inflow'::public.bank_flow_direction
      and income_id is null
      and vendor_payment_id is null
      and operational_expense_id is null
      and vat_tax_payment_id is null
      and payroll_line_id is null
      and transfer_id is null
    )
    or (
      source_kind = 'withdrawal'::public.bank_source_kind
      and direction = 'outflow'::public.bank_flow_direction
      and income_id is null
      and vendor_payment_id is null
      and operational_expense_id is null
      and vat_tax_payment_id is null
      and payroll_line_id is null
      and transfer_id is null
    )
  ) not valid;

alter table public.bank_transactions
  validate constraint bank_tx_link_matches_source_orig;

alter table public.bank_transactions
  drop constraint if exists bank_tx_link_matches_source;

alter table public.bank_transactions
  rename constraint bank_tx_link_matches_source_orig to bank_tx_link_matches_source;

alter table public.bank_transactions
  drop column if exists loan_entry_id;

-- 6. Remove 'loans' permission rows.
delete from public.role_template_permissions where module = 'loans';
delete from public.user_permissions where module = 'loans';
delete from public.permission_modules where key = 'loans';

-- 7. Restore private.audit_label and private.log_activity verbatim from 9a316e3.
create or replace function private.audit_label(target_table text, row_data jsonb)
returns text
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  label text;
begin
  if target_table in ('clients', 'vendors') then
    label := coalesce(
      nullif(btrim(row_data->>'person_name'), ''),
      nullif(btrim(row_data->>'company_name'), '')
    );
  elsif target_table = 'leads' then
    label := nullif(btrim(row_data->>'lead_name'), '');
  elsif target_table in (
    'projects', 'employees', 'assets', 'asset_categories', 'bank_accounts',
    'departments', 'lead_sources', 'lead_stages', 'lead_statuses', 'lead_types',
    'office_expense_categories', 'payment_methods', 'project_expense_categories',
    'project_phases', 'project_types', 'vendor_work_categories'
  ) then
    label := coalesce(
      nullif(btrim(row_data->>'name'), ''),
      nullif(btrim(row_data->>'full_name'), '')
    );
  elsif target_table = 'client_invoices' then
    label := coalesce(
      nullif(btrim(row_data->>'description'), ''),
      'Invoice ' || nullif(row_data->>'issued_on', '')
    );
  elsif target_table = 'vendor_invoices' then
    label := coalesce(
      nullif(btrim(row_data->>'description'), ''),
      'Vendor Invoice ' || nullif(row_data->>'issued_on', '')
    );
  elsif target_table in ('client_payments', 'vendor_payments') then
    label := coalesce(
      nullif(btrim(row_data->>'reference'), ''),
      nullif(btrim(row_data->>'notes'), ''),
      'Payment ' || nullif(row_data->>'paid_on', '')
    );
  elsif target_table = 'vendor_purchase_orders' then
    label := coalesce(
      nullif(btrim(row_data->>'work_type'), ''),
      'Purchase Order ' || nullif(row_data->>'issued_on', '')
    );
  elsif target_table = 'vat_tax_payments' then
    label := coalesce(
      nullif(btrim(row_data->>'notes'), ''),
      'VAT Payment ' || nullif(row_data->>'paid_on', '')
    );
  elsif target_table = 'bank_transactions' then
    label := coalesce(
      nullif(btrim(row_data->>'notes'), ''),
      'Bank Transaction ' || nullif(row_data->>'transaction_date', '')
    );
  elsif target_table = 'bank_transfers' then
    label := coalesce(
      nullif(btrim(row_data->>'notes'), ''),
      'Transfer ' || nullif(row_data->>'transfer_date', '')
    );
  elsif target_table = 'operational_expenses' then
    label := coalesce(
      nullif(btrim(row_data->>'notes'), ''),
      nullif(btrim(row_data->>'category'), ''),
      'Expense ' || nullif(row_data->>'expense_date', '')
    );
  elsif target_table = 'budgets' then
    select d.name || ' ' || (row_data->>'period_year') || '-' || lpad(row_data->>'period_month', 2, '0')
    into label
    from public.departments d
    where d.id = nullif(row_data->>'department_id', '')::uuid;
  elsif target_table = 'payroll_runs' then
    label := 'Payroll ' || coalesce(row_data->>'period_year', '') || '-' || lpad(coalesce(row_data->>'period_month', ''), 2, '0');
  elsif target_table = 'payroll_lines' then
    select e.full_name
    into label
    from public.employees e
    where e.id = nullif(row_data->>'employee_id', '')::uuid;
  elsif target_table = 'profiles' then
    label := coalesce(
      nullif(btrim(row_data->>'display_name'), ''),
      nullif(btrim(row_data->>'email'), '')
    );
  elsif target_table = 'user_invites' then
    label := coalesce(
      nullif(btrim(row_data->>'display_name'), ''),
      nullif(btrim(row_data->>'email'), '')
    );
  elsif target_table = 'permission_modules' then
    label := nullif(btrim(row_data->>'label'), '');
  elsif target_table = 'role_templates' then
    label := nullif(btrim(row_data->>'label'), '');
  elsif target_table = 'role_template_permissions' then
    select rt.label || ' ' || (row_data->>'module')
    into label
    from public.role_templates rt
    where rt.id = nullif(row_data->>'template_id', '')::uuid;
  elsif target_table = 'user_permissions' then
    select coalesce(nullif(btrim(p.display_name), ''), nullif(btrim(p.email), ''), 'User')
      || ' ' || (row_data->>'module')
    into label
    from public.profiles p
    where p.id = nullif(row_data->>'user_id', '')::uuid;
  elsif target_table in ('quotations', 'work_orders', 'issued_documents') then
    label := nullif(btrim(row_data->>'document_no'), '');
  elsif target_table in ('quotation_lines', 'work_order_lines') then
    label := nullif(btrim(row_data->>'item'), '');
  elsif target_table in ('quotation_milestones', 'work_order_milestones') then
    label := nullif(btrim(row_data->>'label'), '');
  elsif target_table = 'company_settings' then
    label := 'Company Settings';
  end if;

  return coalesce(nullif(btrim(label), ''), 'Record');
exception
  when others then
    return 'Record';
end;
$$;

create or replace function private.log_activity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  row_data jsonb;
  new_row jsonb;
  old_row jsonb;
  changed_old jsonb;
  changed_new jsonb;
  module_key text;
  label text;
  row_id text;
  verb text;
begin
  begin
    if tg_op = 'DELETE' then
      verb := 'delete';
      row_data := to_jsonb(old);
    elsif tg_op = 'UPDATE' then
      verb := 'update';
      row_data := to_jsonb(new);
    else
      verb := 'insert';
      row_data := to_jsonb(new);
    end if;

    module_key := case tg_table_name
      when 'leads' then 'leads'
      when 'clients' then 'clients'
      when 'projects' then 'projects'
      when 'vendors' then 'vendors'
      when 'vendor_purchase_orders' then 'purchase_orders'
      when 'vendor_invoices' then 'vendor_payments'
      when 'vendor_payments' then 'vendor_payments'
      when 'client_invoices' then 'client_invoices'
      when 'client_payments' then 'client_invoices'
      when 'bank_accounts' then 'banking'
      when 'bank_transactions' then 'banking'
      when 'bank_transfers' then 'banking'
      when 'operational_expenses' then 'expenses'
      when 'vat_tax_payments' then 'vat_tax'
      when 'budgets' then 'budgets'
      when 'assets' then 'assets'
      when 'asset_categories' then 'assets'
      when 'employees' then 'employees'
      when 'payroll_runs' then 'payroll'
      when 'payroll_lines' then 'payroll'
      when 'profiles' then 'users'
      when 'permission_modules' then 'users'
      when 'role_templates' then 'users'
      when 'role_template_permissions' then 'users'
      when 'user_permissions' then 'users'
      when 'user_invites' then 'users'
      when 'quotations' then 'quotations'
      when 'quotation_lines' then 'quotations'
      when 'quotation_milestones' then 'quotations'
      when 'work_orders' then 'work_orders'
      when 'work_order_lines' then 'work_orders'
      when 'work_order_milestones' then 'work_orders'
      when 'issued_documents' then
        case
          when coalesce(row_data->>'kind', '') = 'purchase_order' then 'purchase_orders'
          else 'client_invoices'
        end
      when 'form_documents' then
        case row_data->>'kind'
          when 'delivery_challan' then
            case when coalesce(row_data->>'purchase_order_id', '') <> '' then 'purchase_orders' else 'projects' end
          when 'payment_voucher' then
            case when coalesce(row_data->>'operational_expense_id', '') <> '' then 'expenses' else 'vendor_payments' end
          when 'completion' then 'projects'
          when 'salary_slip' then 'payroll'
          when 'letter' then
            case when coalesce(row_data->>'project_id', '') <> '' then 'projects' else 'clients' end
          when 'rfq' then 'purchase_orders'
          else 'projects'
        end
      else 'settings'
    end;

    if tg_table_name = 'user_permissions' then
      row_id := (row_data->>'user_id') || ':' || (row_data->>'module');
    elsif tg_table_name = 'role_template_permissions' then
      row_id := (row_data->>'template_id') || ':' || (row_data->>'module');
    else
      row_id := coalesce(row_data->>'id', row_data->>'key', row_data->>'email');
    end if;

    label := case
      when tg_table_name = 'form_documents' then coalesce(nullif(btrim(row_data->>'document_no'), ''), 'Record')
      else private.audit_label(tg_table_name, row_data)
    end;

    if tg_op = 'INSERT' then
      new_row := to_jsonb(new) - 'updated_at' - 'last_sign_in_at';
      changed_old := null;
      changed_new := new_row;
    elsif tg_op = 'DELETE' then
      old_row := to_jsonb(old) - 'updated_at' - 'last_sign_in_at';
      changed_old := old_row;
      changed_new := null;
    else
      new_row := to_jsonb(new) - 'updated_at' - 'last_sign_in_at';
      old_row := to_jsonb(old) - 'updated_at' - 'last_sign_in_at';
      if new_row is not distinct from old_row then
        return new;
      end if;

      select
        coalesce(jsonb_object_agg(entry.key, old_row -> entry.key), '{}'::jsonb),
        coalesce(jsonb_object_agg(entry.key, new_row -> entry.key), '{}'::jsonb)
      into changed_old, changed_new
      from jsonb_each(old_row || new_row) as entry(key, value)
      where (old_row -> entry.key) is distinct from (new_row -> entry.key);
    end if;

    insert into public.activity_log (
      actor_id,
      action,
      module,
      table_name,
      record_id,
      record_label,
      summary,
      old_values,
      new_values
    )
    values (
      auth.uid(),
      verb,
      module_key,
      tg_table_name,
      row_id,
      label,
      case verb
        when 'insert' then 'Added'
        when 'update' then 'Updated'
        else 'Deleted'
      end || ' ' || label,
      changed_old,
      changed_new
    );
  exception
    when others then
      null;
  end;

  if tg_op = 'DELETE' then
    return old;
  end if;

  return new;
end;
$$;

notify pgrst, 'reload schema';

commit;
