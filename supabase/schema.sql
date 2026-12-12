-- Cloud state for review.math.
-- The Vercel API uses the Supabase service role key server-side. Do not expose
-- that key in browser code. RLS stays enabled and browser roles have no access.

create table if not exists public.app_data (
  id text primary key,
  data jsonb not null default '{}'::jsonb,
  updated_at bigint not null default ((extract(epoch from now()) * 1000)::bigint)
);

alter table public.app_data enable row level security;

revoke all on table public.app_data from anon, authenticated;
grant all on table public.app_data to service_role;

-- Private image bucket for topic reference photos. Only the authenticated
-- Vercel API accesses it; browser clients never receive the service key.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('review-assets', 'review-assets', false, 2800000, array['image/webp', 'image/jpeg'])
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;
