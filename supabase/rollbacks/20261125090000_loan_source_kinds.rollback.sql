-- Rollback notes for 20261125090000_loan_source_kinds.sql
--
-- PostgreSQL cannot drop individual values from an existing enum type, so
-- 'loan_received' and 'loan_repayment' remain on public.bank_source_kind.
-- Unused enum values are harmless and do not affect existing constraints,
-- views, or reports once 20261125090100_loans_module.rollback.sql has run.
--
-- Run this read-only check before running 20261125090100_loans_module.rollback.sql;
-- the count must be 0:

select count(*) as loan_bank_tx_count
from public.bank_transactions
where source_kind in ('loan_received', 'loan_repayment');
