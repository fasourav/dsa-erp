-- Rollback for 20261128090000_loan_fixes.sql. Run it BEFORE the M3, M2 and M1 undo files.
-- Restores private.guard_loan_entry and the loans RLS policies exactly as in
-- 20261125090100_loans_module.sql, and drops the lender-name notes trigger.

begin;

drop trigger if exists loans_sync_bank_notes on public.loans;
drop function if exists private.sync_loan_bank_notes();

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

notify pgrst, 'reload schema';

commit;
