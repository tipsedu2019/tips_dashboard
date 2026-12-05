-- Only for a new isolated empty PostgreSQL database.
create role anon;
create role authenticated;
create role supabase_auth_admin;
create schema auth;
create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,banned_until timestamptz);
create table auth.identities(user_id uuid,provider text,identity_data jsonb);
create table public.profiles(id uuid primary key,email text,role text);
