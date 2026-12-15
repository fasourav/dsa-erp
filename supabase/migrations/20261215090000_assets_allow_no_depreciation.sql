alter table public.assets
  drop constraint if exists assets_lifespan_years_check;

alter table public.assets
  add constraint assets_lifespan_years_check check (lifespan_years >= 0);
