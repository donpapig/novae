-- Anvoll Supabase Database Schema
-- Run this in your Supabase SQL Editor (https://supabase.com/dashboard -> SQL Editor)

create extension if not exists "pgcrypto";

create table if not exists public.bookings (
  id uuid primary key default gen_random_uuid(),
  reference_code text unique not null,
  service text not null check (service in ('fitness', 'wellness', 'hiking', 'retreat', 'consulting')),
  preferred_date date not null,
  guests integer not null default 1 check (guests >= 1),
  details jsonb not null default '{}'::jsonb,
  contact_name text not null,
  contact_email text not null,
  contact_phone text,
  payment_method text not null default 'card' check (payment_method in ('card', 'bank_transfer', 'pay_on_arrival')),
  payment_status text not null default 'pending' check (payment_status in ('pending', 'paid', 'refunded', 'failed')),
  amount_cents integer not null default 0,
  currency text not null default 'EUR',
  payment_reference text,
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'completed', 'cancelled')),
  admin_notes text default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists bookings_created_at_idx on public.bookings (created_at desc);
create index if not exists bookings_status_idx on public.bookings (status);
create index if not exists bookings_service_idx on public.bookings (service);

-- Automatically update updated_at
create or replace function public.set_updated_at()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

drop trigger if exists bookings_set_updated_at on public.bookings;
create trigger bookings_set_updated_at
  before update on public.bookings
  for each row execute function public.set_updated_at();

-- Enable Row Level Security
alter table public.bookings enable row level security;

-- Allow anyone (anon/publishable key) to submit a new booking/consultation
drop policy if exists "Allow public booking inserts" on public.bookings;
create policy "Allow public booking inserts"
  on public.bookings
  for insert
  to anon, authenticated
  with check (true);

-- Note: Admin reads and updates are performed by the backend server using SUPABASE_SERVICE_ROLE_KEY,
-- which bypasses RLS securely on the server side.
