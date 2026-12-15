-- Rollback for 20261215090000_assets_allow_no_depreciation.sql.
-- Restores CHECK (lifespan_years > 0). This FAILS if any asset has lifespan 0:
-- first edit those assets to a lifespan of at least 1 year (or delete them).

begin;

alter table public.assets
  drop constraint if exists assets_lifespan_years_check;

alter table public.assets
  add constraint assets_lifespan_years_check check (lifespan_years > 0);

commit;
