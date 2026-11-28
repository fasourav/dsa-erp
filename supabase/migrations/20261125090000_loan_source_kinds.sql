-- Loan ledger source kinds. Added in their own migration because a new enum
-- value cannot be used until the transaction that adds it has committed.

alter type public.bank_source_kind add value if not exists 'loan_received';
alter type public.bank_source_kind add value if not exists 'loan_repayment';
