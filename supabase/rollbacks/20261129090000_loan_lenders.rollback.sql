-- Rollback for 20261129090000_loan_lenders.sql. Run it BEFORE the M4, M3, M2 and M1 undo files.
-- Drops loans.lender_id (loans.lender_name and loans.loan_type already hold the right values,
-- so loans keep working), drops public.lenders (lender contact_person, phone and notes data is
-- lost), drops the M5 helper functions, and restores private.audit_label and
-- private.log_activity to their M2 definitions.

begin;

drop trigger if exists loans_sync_bank_notes_lender on public.loans;
drop trigger if exists loans_apply_lender on public.loans;

alter table public.loans drop column if exists lender_id;

drop table if exists public.lenders;

drop function if exists private.loans_apply_lender();
drop function if exists private.sync_loans_from_lender();
drop function if exists private.normalize_lender();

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
  elsif target_table = 'loans' then
    label := nullif(btrim(row_data->>'lender_name'), '');
  elsif target_table = 'loan_entries' then
    label := 'Loan ' || initcap(coalesce(row_data->>'kind', 'entry')) || coalesce(' ' || nullif(row_data->>'entry_date', ''), '');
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
      when 'loans' then 'loans'
      when 'loan_entries' then 'loans'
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
