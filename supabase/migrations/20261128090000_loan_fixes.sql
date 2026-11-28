-- v1.5.0 loan fixes (M4). Additive: runs after 20261125090200_loan_reports.sql.
-- 1. guard_loan_entry: date-order check and inactive bank account check.
-- 2. Lender rename refreshes the notes on that loan's bank lines.
-- 3. Loans data needs Show Financial Figures (owners always see it), like bank reconciliation.
-- Undo: supabase/rollbacks/20261128090000_loan_fixes.rollback.sql

-- 1. Replace private.guard_loan_entry (body from 20261125090100_loans_module.sql
--    plus the two blocks marked "v1.5.0 fix"). Grants from M2 still apply.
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
  v_bad_date date;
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

  -- v1.5.0 fix: new money can't go into, or be moved to, an inactive bank account.
  if (tg_op = 'INSERT' or (tg_op = 'UPDATE' and NEW.bank_account_id is distinct from OLD.bank_account_id))
     and exists (
       select 1
       from public.bank_accounts ba
       where ba.id = NEW.bank_account_id
         and not ba.is_active
     )
  then
    raise exception 'Choose an active bank account.';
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

  -- v1.5.0 fix: date order. On every date, principal repaid up to and including
  -- that date must not exceed principal received up to and including that date.
  -- Same-day receipts and repayments count together. No repayment, not even
  -- interest-only, may be dated before the first money was received.
  with entries as (
    select le.kind, le.entry_date, le.principal_amount
    from public.loan_entries le
    where le.loan_id = v_loan_id
      and (tg_op = 'INSERT' or le.id <> OLD.id)
    union all
    select NEW.kind, NEW.entry_date, NEW.principal_amount
    where tg_op in ('INSERT', 'UPDATE')
  ),
  per_day as (
    select
      e.entry_date,
      coalesce(sum(e.principal_amount) filter (where e.kind = 'disbursement'), 0) as received,
      coalesce(sum(e.principal_amount) filter (where e.kind = 'repayment'), 0) as repaid,
      bool_or(e.kind = 'repayment') as has_repayment
    from entries e
    group by e.entry_date
  ),
  running as (
    select
      d.entry_date,
      sum(d.received) over (order by d.entry_date) as received_to_date,
      sum(d.repaid) over (order by d.entry_date) as repaid_to_date,
      d.has_repayment
    from per_day d
  )
  select min(r.entry_date)
  into v_bad_date
  from running r
  where r.repaid_to_date > r.received_to_date
     or (r.has_repayment and r.received_to_date = 0);

  if v_bad_date is not null then
    raise exception 'A repayment can''t be dated before the loan money it repays was received.';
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

-- 2. Lender rename keeps bank line notes in step.
create or replace function private.sync_loan_bank_notes()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Same note format as public.sync_loan_entry_bank_tx().
  -- Bank lines inside a reconciled (locked) period are left unchanged.
  update public.bank_transactions bt
  set notes = left('Loan · ' || coalesce(NEW.lender_name, '') || coalesce(' — ' || nullif(btrim(le.notes), ''), ''), 1000)
  from public.loan_entries le
  where le.loan_id = NEW.id
    and bt.loan_entry_id = le.id
    and bt.notes is distinct from left('Loan · ' || coalesce(NEW.lender_name, '') || coalesce(' — ' || nullif(btrim(le.notes), ''), ''), 1000)
    and not private.bank_date_locked(bt.bank_account_id, bt.transaction_date);
  return NEW;
end;
$$;

revoke all on function private.sync_loan_bank_notes() from public, anon;
grant execute on function private.sync_loan_bank_notes() to authenticated, service_role;

drop trigger if exists loans_sync_bank_notes on public.loans;
create trigger loans_sync_bank_notes
  after update of lender_name on public.loans
  for each row
  when (OLD.lender_name is distinct from NEW.lender_name)
  execute function private.sync_loan_bank_notes();

-- 3. RLS: Loans view/add/edit/delete also require private.sees_money()
--    (owner, or active profile with show_financials). loan_balances is
--    security_invoker, so it follows these policies.
drop policy if exists "loans_select" on public.loans;
create policy "loans_select" on public.loans
  for select to authenticated
  using (private.sees_money() and private.can('loans', 'view'));

drop policy if exists "loans_insert" on public.loans;
create policy "loans_insert" on public.loans
  for insert to authenticated
  with check (private.sees_money() and private.can('loans', 'add'));

drop policy if exists "loans_update" on public.loans;
create policy "loans_update" on public.loans
  for update to authenticated
  using (private.sees_money() and private.can('loans', 'edit'))
  with check (private.sees_money() and private.can('loans', 'edit'));

drop policy if exists "loans_delete" on public.loans;
create policy "loans_delete" on public.loans
  for delete to authenticated
  using (private.sees_money() and private.can('loans', 'delete'));

drop policy if exists "loan_entries_select" on public.loan_entries;
create policy "loan_entries_select" on public.loan_entries
  for select to authenticated
  using (private.sees_money() and private.can('loans', 'view'));

drop policy if exists "loan_entries_insert" on public.loan_entries;
create policy "loan_entries_insert" on public.loan_entries
  for insert to authenticated
  with check (private.sees_money() and private.can('loans', 'add'));

drop policy if exists "loan_entries_update" on public.loan_entries;
create policy "loan_entries_update" on public.loan_entries
  for update to authenticated
  using (private.sees_money() and private.can('loans', 'edit'))
  with check (private.sees_money() and private.can('loans', 'edit'));

drop policy if exists "loan_entries_delete" on public.loan_entries;
create policy "loan_entries_delete" on public.loan_entries
  for delete to authenticated
  using (private.sees_money() and private.can('loans', 'delete'));

notify pgrst, 'reload schema';
