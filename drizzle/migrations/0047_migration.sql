create table public.rewrite_jobs (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null,
  template_id uuid not null,
  ai_model text not null default 'llama-only',
  status text not null default 'paused',
  stop_after int not null default 5,
  done_count int not null default 0,
  lease_until timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.rewrite_items (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.rewrite_jobs(id) on delete cascade,
  position int not null,
  slug text not null,
  wp_post_id int,
  orig_title text,
  orig_link text,
  orig_featured_media int,
  orig_content text,
  internal_links jsonb not null default '[]',
  status text not null default 'pending',
  attempts int not null default 0,
  error text,
  check_result jsonb,
  cost_usd numeric,
  updated_at timestamptz not null default now(),
  unique (job_id, slug)
);
create index rewrite_items_job_status on public.rewrite_items(job_id, status, position);
alter table public.rewrite_jobs enable row level security;
alter table public.rewrite_items enable row level security;
create policy "rewrite_jobs all" on public.rewrite_jobs for all to anon, authenticated using (true) with check (true);
create policy "rewrite_items all" on public.rewrite_items for all to anon, authenticated using (true) with check (true);
grant all on public.rewrite_jobs, public.rewrite_items to anon, authenticated, service_role;