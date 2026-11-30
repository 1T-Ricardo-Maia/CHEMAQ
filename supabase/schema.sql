-- CHEMAQ: tabelas da nuvem (Supabase). Cole tudo no SQL Editor do projeto e clique em Run.
-- Pode rodar de novo sem problema: só cria o que ainda não existe.
-- Cada usuário só enxerga e altera as próprias linhas (RLS), então a chave pública
-- (anon) pode ficar no site, que é público.

-- Os dados do CHEMAQ: uma linha por usuário, com tudo em JSON e um número de revisão.
create table if not exists public.chemaq_dados (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  dados jsonb not null,
  rev bigint not null default 1,
  atualizado_em timestamptz not null default now(),
  aparelho text
);

-- Uma cópia por dia, guardada 45 dias, para voltar atrás se algo sair errado.
create table if not exists public.chemaq_historico (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  dados jsonb not null,
  criado_em timestamptz not null default now(),
  aparelho text
);
create index if not exists chemaq_historico_user_data on public.chemaq_historico (user_id, criado_em desc);

alter table public.chemaq_dados enable row level security;
alter table public.chemaq_historico enable row level security;

drop policy if exists "chemaq_dados do proprio usuario" on public.chemaq_dados;
create policy "chemaq_dados do proprio usuario" on public.chemaq_dados
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "chemaq_historico do proprio usuario" on public.chemaq_historico;
create policy "chemaq_historico do proprio usuario" on public.chemaq_historico
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Quem não entrou (anon) não acessa nada.
revoke all on public.chemaq_dados, public.chemaq_historico from anon;
grant select, insert, update, delete on public.chemaq_dados, public.chemaq_historico to authenticated;
