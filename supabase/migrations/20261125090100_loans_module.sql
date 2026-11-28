-- Loans module (Phase 1: borrowed loans — bank, personal, director).
-- Additive schema only. Requires 20261125090000_loan_source_kinds.sql to be
-- committed first so 'loan_received' and 'loan_repayment' exist on
-- public.bank_source_kind.

-- 1. Permission module (owners only by default; grantable to named users).
insert into public.permission_modules (key, label, sort_order, owners_only)
values ('loans', 'Loans', 155, false)
on conflict (key) do update
set label = excluded.label,
    sort_order = excluded.sort_order,
    owners_only = excluded.owners_only;

insert into public.role_template_permissions (
  template_id, module, can_view, can_add, can_edit, can_delete
)
select t.id, 'loans', false, false, false, false
from public.role_templates t
on conflict (template_id, module) do nothing;

-- 2. Tables and computed balances view.
create table public.loans (
  id uuid primary key default gen_random_uuid(),
  lender_name text not null,
  loan_type text not null,
  reference text null,
  principal numeric(14, 2) not null,
  start_date date not null,
  interest_rate numeric(6, 3) null,
  term_months integer null,
  status text not null default 'active',
  notes text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  constraint loans_lender_name_check
    check (char_length(btrim(lender_name)) between 1 and 120),
  constraint loans_loan_type_check
    check (loan_type in ('bank', 'personal', 'director')),
  constraint loans_reference_check
    check (reference is null or char_length(reference) <= 80),
  constraint loans_principal_check
    check (principal > 0 and principal <= 999999999.99),
  constraint loans_interest_rate_check
    check (interest_rate is null or (interest_rate >= 0 and interest_rate <= 100)),
  constraint loans_term_months_check
    check (term_months is null or (term_months between 1 and 600)),
  constraint loans_status_check
    check (status in ('active', 'closed')),
  constraint loans_notes_check
    check (notes is null or char_length(notes) <= 1000)
);

create index loans_status_start_date_idx
  on public.loans (status, start_date desc, created_at desc);

create table public.loan_entries (
  id uuid primary key default gen_random_uuid(),
  loan_id uuid not null
    constraint loan_entries_loan_id_fkey
    references public.loans(id) on delete restrict,
  kind text not null,
  entry_date date not null,
  bank_account_id uuid not null
    constraint loan_entries_bank_account_id_fkey
    references public.bank_accounts(id) on delete restrict,
  principal_amount numeric(14, 2) not null default 0,
  interest_amount numeric(14, 2) not null default 0,
  amount numeric(14, 2) generated always as (principal_amount + interest_amount) stored,
  payment_method text null,
  notes text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  constraint loan_entries_kind_check
    check (kind in ('disbursement', 'repayment')),
  constraint loan_entries_principal_amount_check
    check (principal_amount >= 0),
  constraint loan_entries_interest_amount_check
    check (interest_amount >= 0),
  constraint loan_entries_amount_check
    check (amount > 0 and amount <= 999999999.99),
  constraint loan_entries_notes_check
    check (notes is null or char_length(notes) <= 1000),
  constraint loan_entries_kind_shape
    check (
      (kind = 'disbursement' and interest_amount = 0 and principal_amount > 0)
      or (kind = 'repayment')
    )
);

create index loan_entries_loan_date_idx
  on public.loan_entries (loan_id, entry_date desc, created_at desc);

create index loan_entries_entry_date_idx
  on public.loan_entries (entry_date);

create index loan_entries_bank_account_id_idx
  on public.loan_entries (bank_account_id);

create or replace view public.loan_balances
with (security_invoker = true) as
select
  l.id as loan_id,
  coalesce(sum(le.principal_amount) filter (where le.kind = 'disbursement'), 0)::numeric(14, 2) as disbursed,
  coalesce(sum(le.principal_amount) filter (where le.kind = 'repayment'), 0)::numeric(14, 2) as principal_repaid,
  coalesce(sum(le.interest_amount) filter (where le.kind = 'repayment'), 0)::numeric(14, 2) as interest_paid,
  (
    coalesce(sum(le.principal_amount) filter (where le.kind = 'disbursement'), 0)
    - coalesce(sum(le.principal_amount) filter (where le.kind = 'repayment'), 0)
  )::numeric(14, 2) as outstanding,
  max(le.entry_date) filter (where le.kind = 'repayment') as last_repayment_on
from public.loans l
left join public.loan_entries le on le.loan_id = l.id
group by l.id;

alter view public.loan_balances set (security_invoker = true);

-- 3. Extend public.bank_transactions and its readable view.
alter table public.bank_transactions
  add column if not exists loan_entry_id uuid null
    constraint bank_transactions_loan_entry_id_fkey
    references public.loan_entries(id) on delete cascade;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'bank_transactions_loan_entry_id_key'
      and conrelid = 'public.bank_transactions'::regclass
  ) then
    alter table public.bank_transactions
      add constraint bank_transactions_loan_entry_id_key unique (loan_entry_id);
  end if;
end $$;

grant select (loan_entry_id) on public.bank_transactions to authenticated;

alter table public.bank_transactions
  drop constraint if exists bank_tx_link_matches_source_v2;

alter table public.bank_transactions
  add constraint bank_tx_link_matches_source_v2 check (
    (
      source_kind = 'project_income'::public.bank_source_kind
      and direction = 'inflow'::public.bank_flow_direction
      and income_id is not null
      and vendor_payment_id is null
      and operational_expense_id is null
      and vat_tax_payment_id is null
      and payroll_line_id is null
      and transfer_id is null
      and loan_entry_id is null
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
      and loan_entry_id is null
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
      and loan_entry_id is null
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
      and loan_entry_id is null
    )
    or (
      source_kind = 'other'::public.bank_source_kind
      and income_id is null
      and vendor_payment_id is null
      and operational_expense_id is null
      and vat_tax_payment_id is null
      and payroll_line_id is null
      and transfer_id is null
      and loan_entry_id is null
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
      and loan_entry_id is null
    )
    or (
      source_kind = 'transfer'::public.bank_source_kind
      and transfer_id is not null
      and income_id is null
      and vendor_payment_id is null
      and operational_expense_id is null
      and vat_tax_payment_id is null
      and payroll_line_id is null
      and loan_entry_id is null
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
      and loan_entry_id is null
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
      and loan_entry_id is null
    )
    or (
      source_kind = 'loan_received'::public.bank_source_kind
      and direction = 'inflow'::public.bank_flow_direction
      and loan_entry_id is not null
      and income_id is null
      and vendor_payment_id is null
      and operational_expense_id is null
      and vat_tax_payment_id is null
      and payroll_line_id is null
      and transfer_id is null
    )
    or (
      source_kind = 'loan_repayment'::public.bank_source_kind
      and direction = 'outflow'::public.bank_flow_direction
      and loan_entry_id is not null
      and income_id is null
      and vendor_payment_id is null
      and operational_expense_id is null
      and vat_tax_payment_id is null
      and payroll_line_id is null
      and transfer_id is null
    )
  ) not valid;

alter table public.bank_transactions
  validate constraint bank_tx_link_matches_source_v2;

alter table public.bank_transactions
  drop constraint if exists bank_tx_link_matches_source;

alter table public.bank_transactions
  rename constraint bank_tx_link_matches_source_v2 to bank_tx_link_matches_source;

create or replace function private.bank_transactions_readable_rows_v2()
returns table (
  id uuid,
  bank_account_id uuid,
  transaction_date date,
  created_at timestamptz,
  direction public.bank_flow_direction,
  amount numeric,
  source_kind public.bank_source_kind,
  payment_method text,
  project_id uuid,
  notes text,
  income_id uuid,
  vendor_payment_id uuid,
  operational_expense_id uuid,
  vat_tax_payment_id uuid,
  payroll_line_id uuid,
  transfer_id uuid,
  loan_entry_id uuid
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    t.id,
    t.bank_account_id,
    t.transaction_date,
    t.created_at,
    t.direction,
    case when private.sees_financials() then t.amount else null end as amount,
    t.source_kind,
    t.payment_method,
    t.project_id,
    t.notes,
    t.income_id,
    t.vendor_payment_id,
    t.operational_expense_id,
    t.vat_tax_payment_id,
    t.payroll_line_id,
    t.transfer_id,
    t.loan_entry_id
  from public.bank_transactions t
  where private.can('banking', 'view')
     or private.can('dashboard', 'view');
$$;

revoke all on function private.bank_transactions_readable_rows_v2() from public, anon;
grant execute on function private.bank_transactions_readable_rows_v2() to authenticated, service_role;

create or replace view public.bank_transactions_readable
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
  transfer_id,
  loan_entry_id
from private.bank_transactions_readable_rows_v2();

alter view public.bank_transactions_readable set (security_invoker = true);

-- 4. Guard functions and triggers.
create or replace function private.guard_loan_entry()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_loan_id uuid;
  v_status text;
  v_principal numeric(14, 2);
  v_start_date date;
  v_disbursed numeric(14, 2);
  v_principal_repaid numeric(14, 2);
begin
  if tg_op = 'UPDATE' and (
    NEW.loan_id is distinct from OLD.loan_id
    or NEW.kind is distinct from OLD.kind
  ) then
    raise exception 'Delete this entry and add a new one instead.';
  end if;

  v_loan_id := case when tg_op = 'DELETE' then OLD.loan_id else NEW.loan_id end;

  select l.status, l.principal, l.start_date
  into v_status, v_principal, v_start_date
  from public.loans l
  where l.id = v_loan_id
  for update;

  if not found then
    if tg_op = 'DELETE' then
      return OLD;
    end if;
    raise exception 'Loan could not be found.';
  end if;

  if tg_op = 'INSERT' and v_status = 'closed' then
    raise exception 'This loan is closed. Reopen it first.';
  end if;

  if tg_op in ('INSERT', 'UPDATE') and NEW.entry_date < v_start_date then
    raise exception 'This date can''t be earlier than the loan''s start date.';
  end if;

  select
    coalesce(sum(le.principal_amount) filter (where le.kind = 'disbursement'), 0),
    coalesce(sum(le.principal_amount) filter (where le.kind = 'repayment'), 0)
  into v_disbursed, v_principal_repaid
  from public.loan_entries le
  where le.loan_id = v_loan_id
    and (tg_op = 'INSERT' or le.id <> OLD.id);

  if tg_op in ('INSERT', 'UPDATE') then
    if NEW.kind = 'disbursement' then
      v_disbursed := v_disbursed + coalesce(NEW.principal_amount, 0);
    elsif NEW.kind = 'repayment' then
      v_principal_repaid := v_principal_repaid + coalesce(NEW.principal_amount, 0);
    end if;
  end if;

  if v_disbursed > v_principal then
    raise exception 'That is more than the principal. Edit the loan first.';
  end if;

  if v_principal_repaid > v_disbursed then
    raise exception 'That repays more principal than is still owed.';
  end if;

  if v_status = 'closed' and v_disbursed > v_principal_repaid then
    raise exception 'This loan is closed. Reopen it first.';
  end if;

  if tg_op = 'DELETE' then
    return OLD;
  end if;
  return NEW;
end;
$$;

create or replace function private.guard_loan_status()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_disbursed numeric(14, 2);
  v_principal_repaid numeric(14, 2);
  v_outstanding numeric(14, 2);
begin
  select
    coalesce(sum(le.principal_amount) filter (where le.kind = 'disbursement'), 0),
    coalesce(sum(le.principal_amount) filter (where le.kind = 'repayment'), 0)
  into v_disbursed, v_principal_repaid
  from public.loan_entries le
  where le.loan_id = NEW.id;

  v_outstanding := v_disbursed - v_principal_repaid;

  if NEW.principal < v_disbursed then
    raise exception 'Principal cannot be less than the amount already received.';
  end if;

  if NEW.start_date is distinct from OLD.start_date then
    if exists (
      select 1
      from public.loan_entries le
      where le.loan_id = NEW.id
        and le.entry_date < NEW.start_date
    ) then
      raise exception 'The start date can''t be later than an existing disbursement or repayment.';
    end if;
  end if;

  if NEW.status = 'closed' and v_outstanding > 0 then
    raise exception 'You can only close a loan when outstanding principal is 0.';
  end if;

  return NEW;
end;
$$;

create or replace function public.sync_loan_entry_bank_tx()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_lender_name text;
begin
  select l.lender_name
  into v_lender_name
  from public.loans l
  where l.id = NEW.loan_id;

  insert into public.bank_transactions (
    bank_account_id,
    direction,
    source_kind,
    transaction_date,
    amount,
    payment_method,
    loan_entry_id,
    project_id,
    notes
  ) values (
    NEW.bank_account_id,
    case
      when NEW.kind = 'disbursement' then 'inflow'::public.bank_flow_direction
      else 'outflow'::public.bank_flow_direction
    end,
    case
      when NEW.kind = 'disbursement' then 'loan_received'::public.bank_source_kind
      else 'loan_repayment'::public.bank_source_kind
    end,
    NEW.entry_date,
    NEW.amount,
    NEW.payment_method,
    NEW.id,
    null,
    left('Loan · ' || coalesce(v_lender_name, '') || coalesce(' — ' || nullif(btrim(NEW.notes), ''), ''), 1000)
  )
  on conflict (loan_entry_id) do update set
    bank_account_id = excluded.bank_account_id,
    direction = excluded.direction,
    source_kind = excluded.source_kind,
    transaction_date = excluded.transaction_date,
    amount = excluded.amount,
    payment_method = excluded.payment_method,
    project_id = excluded.project_id,
    notes = excluded.notes;

  return NEW;
end;
$$;

create or replace function private.guard_loan_bank_tx()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if OLD.loan_entry_id is not null
     and pg_trigger_depth() = 1
     and exists (
       select 1
       from public.loan_entries le
       where le.id = OLD.loan_entry_id
     )
  then
    raise exception 'This transaction comes from a loan. Change it in Loans.';
  end if;

  if tg_op = 'DELETE' then
    return OLD;
  end if;
  return NEW;
end;
$$;

revoke all on function private.guard_loan_entry() from public, anon;
revoke all on function private.guard_loan_status() from public, anon;
revoke all on function public.sync_loan_entry_bank_tx() from public, anon;
revoke all on function private.guard_loan_bank_tx() from public, anon;

grant execute on function private.guard_loan_entry() to authenticated, service_role;
grant execute on function private.guard_loan_status() to authenticated, service_role;
grant execute on function public.sync_loan_entry_bank_tx() to authenticated, service_role;
grant execute on function private.guard_loan_bank_tx() to authenticated, service_role;

drop trigger if exists loans_version on public.loans;
create trigger loans_version
  before update on public.loans
  for each row execute function private.guard_record_version();

drop trigger if exists loans_activity on public.loans;
create trigger loans_activity
  after insert or update or delete on public.loans
  for each row execute function private.log_activity();

drop trigger if exists loans_date_not_future on public.loans;
create trigger loans_date_not_future
  before insert or update of start_date on public.loans
  for each row execute function private.guard_date_not_future('start_date', 'Start date');

drop trigger if exists loans_stamp_created_by on public.loans;
create trigger loans_stamp_created_by
  before insert on public.loans
  for each row execute function private.stamp_created_by();

drop trigger if exists loans_status_guard on public.loans;
create trigger loans_status_guard
  before update on public.loans
  for each row execute function private.guard_loan_status();

drop trigger if exists loan_entries_version on public.loan_entries;
create trigger loan_entries_version
  before update on public.loan_entries
  for each row execute function private.guard_record_version();

drop trigger if exists loan_entries_activity on public.loan_entries;
create trigger loan_entries_activity
  after insert or update or delete on public.loan_entries
  for each row execute function private.log_activity();

drop trigger if exists loan_entries_date_not_future on public.loan_entries;
create trigger loan_entries_date_not_future
  before insert or update of entry_date on public.loan_entries
  for each row execute function private.guard_date_not_future('entry_date', 'Entry date');

drop trigger if exists loan_entries_stamp_created_by on public.loan_entries;
create trigger loan_entries_stamp_created_by
  before insert on public.loan_entries
  for each row execute function private.stamp_created_by();

drop trigger if exists loan_entries_guard on public.loan_entries;
create trigger loan_entries_guard
  before insert or update or delete on public.loan_entries
  for each row execute function private.guard_loan_entry();

drop trigger if exists loan_entries_sync_bank on public.loan_entries;
create trigger loan_entries_sync_bank
  after insert or update on public.loan_entries
  for each row execute function public.sync_loan_entry_bank_tx();

drop trigger if exists bank_transactions_loan_guard on public.bank_transactions;
create trigger bank_transactions_loan_guard
  before update or delete on public.bank_transactions
  for each row execute function private.guard_loan_bank_tx();

-- 5. RLS and table grants.
alter table public.loans enable row level security;
alter table public.loan_entries enable row level security;

drop policy if exists "loans_select" on public.loans;
create policy "loans_select" on public.loans
  for select to authenticated
  using (private.can('loans', 'view'));

drop policy if exists "loans_insert" on public.loans;
create policy "loans_insert" on public.loans
  for insert to authenticated
  with check (private.can('loans', 'add'));

drop policy if exists "loans_update" on public.loans;
create policy "loans_update" on public.loans
  for update to authenticated
  using (private.can('loans', 'edit'))
  with check (private.can('loans', 'edit'));

drop policy if exists "loans_delete" on public.loans;
create policy "loans_delete" on public.loans
  for delete to authenticated
  using (private.can('loans', 'delete'));

drop policy if exists "loan_entries_select" on public.loan_entries;
create policy "loan_entries_select" on public.loan_entries
  for select to authenticated
  using (private.can('loans', 'view'));

drop policy if exists "loan_entries_insert" on public.loan_entries;
create policy "loan_entries_insert" on public.loan_entries
  for insert to authenticated
  with check (private.can('loans', 'add'));

drop policy if exists "loan_entries_update" on public.loan_entries;
create policy "loan_entries_update" on public.loan_entries
  for update to authenticated
  using (private.can('loans', 'edit'))
  with check (private.can('loans', 'edit'));

drop policy if exists "loan_entries_delete" on public.loan_entries;
create policy "loan_entries_delete" on public.loan_entries
  for delete to authenticated
  using (private.can('loans', 'delete'));

revoke all on table public.loans, public.loan_entries, public.loan_balances from public, anon;
grant select, insert, update, delete on public.loans, public.loan_entries to authenticated, service_role;
grant select on public.loan_balances to authenticated, service_role;

-- 6. Activity log and audit labels.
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
