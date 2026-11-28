-- v1.5.2 Lenders list (M5). Additive. Runs after 20261128090000_loan_fixes.sql.
-- 1. public.lenders + case/space-insensitive unique name.
-- 2. loans.lender_id (FK, on delete restrict), back-filled from loans.lender_name, then NOT NULL.
-- 3. loans.lender_name / loans.loan_type become copies kept in step with the lender by triggers.
-- 4. RLS identical to loans (sees_money + loans permission).
-- 5. Activity log: lenders belong to the Loans module.
-- Undo: supabase/rollbacks/20261129090000_loan_lenders.rollback.sql

-- 1. Lenders.
create table public.lenders (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  lender_type text not null,
  contact_person text null,
  phone text null,
  notes text null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  constraint lenders_name_check
    check (char_length(btrim(name)) between 1 and 120),
  constraint lenders_lender_type_check
    check (lender_type in ('bank', 'personal', 'director')),
  constraint lenders_contact_person_check
    check (contact_person is null or char_length(contact_person) <= 120),
  constraint lenders_phone_check
    check (phone is null or char_length(phone) <= 40),
  constraint lenders_notes_check
    check (notes is null or char_length(notes) <= 1000)
);

create unique index lenders_name_ci
  on public.lenders (lower(btrim(regexp_replace(name, '\s+', ' ', 'g'))));

create index lenders_is_active_name_idx
  on public.lenders (is_active, name);

-- 2. loans.lender_id (nullable until back-filled).
alter table public.loans add column lender_id uuid null;

alter table public.loans
  add constraint loans_lender_id_fkey
  foreign key (lender_id) references public.lenders(id) on delete restrict;

create index loans_lender_id_idx on public.loans (lender_id);

-- 3. Back-fill lenders from the distinct existing lender names. Names are compared
--    ignoring capitals and runs of spaces. When the same lender has several loans,
--    the newest loan decides the stored spelling and type. (No lenders triggers exist
--    yet, so this writes no activity-log rows.)
insert into public.lenders (name, lender_type, created_by)
select distinct on (k.name_key)
  k.clean_name,
  l.loan_type,
  l.created_by
from public.loans l
cross join lateral (
  select
    btrim(regexp_replace(l.lender_name, '\s+', ' ', 'g')) as clean_name,
    lower(btrim(regexp_replace(l.lender_name, '\s+', ' ', 'g'))) as name_key
) k
order by k.name_key, l.start_date desc, l.created_at desc, l.id desc;

-- 4. Trigger function: loans take their name and type from the lender.
create or replace function private.loans_apply_lender()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_lender_id uuid;
  v_name text;
  v_type text;
  v_active boolean;
  v_clean text;
begin
  -- Legacy callers (app v1.5.1) send lender_name + loan_type and no lender_id.
  if NEW.lender_id is null and tg_op = 'INSERT' then
    v_clean := btrim(regexp_replace(coalesce(NEW.lender_name, ''), '\s+', ' ', 'g'));
    if v_clean = '' then
      raise exception 'Choose a lender.';
    end if;
    select ld.id
    into v_lender_id
    from public.lenders ld
    where lower(btrim(regexp_replace(ld.name, '\s+', ' ', 'g'))) = lower(v_clean);
    if v_lender_id is null then
      insert into public.lenders (name, lender_type)
      values (v_clean, NEW.loan_type)
      returning id into v_lender_id;
    end if;
    NEW.lender_id := v_lender_id;
  end if;

  if NEW.lender_id is null then
    raise exception 'Choose a lender.';
  end if;

  select ld.name, ld.lender_type, ld.is_active
  into v_name, v_type, v_active
  from public.lenders ld
  where ld.id = NEW.lender_id;

  if not found then
    raise exception 'Lender could not be found.';
  end if;

  -- New loans, and loans moved to another lender, need an active lender.
  -- Existing loans on a lender that is later set Inactive stay fully editable.
  if (tg_op = 'INSERT' or (tg_op = 'UPDATE' and NEW.lender_id is distinct from OLD.lender_id))
     and not v_active
  then
    raise exception 'Choose an active lender.';
  end if;

  NEW.lender_name := v_name;
  NEW.loan_type := v_type;
  return NEW;
end;
$$;

-- Lender rename or type change flows to its loans. The UPDATE names lender_name, so the
-- M4 trigger loans_sync_bank_notes refreshes the bank-line notes (reconciled periods are
-- skipped by that function, as before).
create or replace function private.sync_loans_from_lender()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.loans l
  set lender_name = NEW.name,
      loan_type = NEW.lender_type
  where l.lender_id = NEW.id
    and (l.lender_name is distinct from NEW.name
         or l.loan_type is distinct from NEW.lender_type);
  return NEW;
end;
$$;

-- Keeps the stored name tidy: trimmed, single spaces.
create or replace function private.normalize_lender()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  NEW.name := btrim(regexp_replace(NEW.name, '\s+', ' ', 'g'));
  return NEW;
end;
$$;

revoke all on function private.loans_apply_lender() from public, anon;
revoke all on function private.sync_loans_from_lender() from public, anon;
revoke all on function private.normalize_lender() from public, anon;
grant execute on function private.loans_apply_lender() to authenticated, service_role;
grant execute on function private.sync_loans_from_lender() to authenticated, service_role;
grant execute on function private.normalize_lender() to authenticated, service_role;

-- Triggers on loans. "loans_apply_lender" sorts before the other BEFORE triggers on loans
-- (loans_date_not_future, loans_stamp_created_by, loans_status_guard, loans_version).
drop trigger if exists loans_apply_lender on public.loans;
create trigger loans_apply_lender
  before insert or update on public.loans
  for each row execute function private.loans_apply_lender();

-- Changing a loan's lender refreshes the bank-line notes (same function as M4).
drop trigger if exists loans_sync_bank_notes_lender on public.loans;
create trigger loans_sync_bank_notes_lender
  after update of lender_id on public.loans
  for each row
  when (OLD.lender_id is distinct from NEW.lender_id)
  execute function private.sync_loan_bank_notes();

-- 5. Link every existing loan to its lender (this also runs the triggers above, so the
--    name and type copies and the bank-line notes end up consistent).
update public.loans l
set lender_id = ld.id
from public.lenders ld
where l.lender_id is null
  and lower(btrim(regexp_replace(ld.name, '\s+', ' ', 'g')))
    = lower(btrim(regexp_replace(l.lender_name, '\s+', ' ', 'g')));

do $$
begin
  if exists (select 1 from public.loans where lender_id is null) then
    raise exception 'Lender back-fill failed: some loans have no lender.';
  end if;
end $$;

alter table public.loans alter column lender_id set not null;

-- 6. Triggers on lenders (created after the back-fill on purpose).
drop trigger if exists lenders_normalize on public.lenders;
create trigger lenders_normalize
  before insert or update of name on public.lenders
  for each row execute function private.normalize_lender();

drop trigger if exists lenders_version on public.lenders;
create trigger lenders_version
  before update on public.lenders
  for each row execute function private.guard_record_version();

drop trigger if exists lenders_activity on public.lenders;
create trigger lenders_activity
  after insert or update or delete on public.lenders
  for each row execute function private.log_activity();

drop trigger if exists lenders_stamp_created_by on public.lenders;
create trigger lenders_stamp_created_by
  before insert on public.lenders
  for each row execute function private.stamp_created_by();

drop trigger if exists lenders_sync_loans on public.lenders;
create trigger lenders_sync_loans
  after update of name, lender_type on public.lenders
  for each row
  when (OLD.name is distinct from NEW.name or OLD.lender_type is distinct from NEW.lender_type)
  execute function private.sync_loans_from_lender();

-- 7. RLS and grants (same rule as loans after M4).
alter table public.lenders enable row level security;

drop policy if exists "lenders_select" on public.lenders;
create policy "lenders_select" on public.lenders
  for select to authenticated
  using (private.sees_money() and private.can('loans', 'view'));

drop policy if exists "lenders_insert" on public.lenders;
create policy "lenders_insert" on public.lenders
  for insert to authenticated
  with check (private.sees_money() and private.can('loans', 'add'));

drop policy if exists "lenders_update" on public.lenders;
create policy "lenders_update" on public.lenders
  for update to authenticated
  using (private.sees_money() and private.can('loans', 'edit'))
  with check (private.sees_money() and private.can('loans', 'edit'));

drop policy if exists "lenders_delete" on public.lenders;
create policy "lenders_delete" on public.lenders
  for delete to authenticated
  using (private.sees_money() and private.can('loans', 'delete'));

revoke all on table public.lenders from public, anon;
grant select, insert, update, delete on public.lenders to authenticated, service_role;

-- 8. Activity log: lenders belong to the Loans module.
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
  elsif target_table = 'lenders' then
    label := nullif(btrim(row_data->>'name'), '');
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
      when 'lenders' then 'loans'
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
