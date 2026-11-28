-- SameHere MVP schema + row level security. Apply in the Supabase SQL editor (or `supabase db push`).
create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- tables
create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) > 0),
  chain text not null default 'solana' check (chain in ('solana','stellar')),
  multisig_ref text not null,
  treasury_address text not null,
  asset jsonb not null,                       -- {"code":"USDC","id":"<mint>","decimals":6}
  threshold int not null default 2 check (threshold >= 1),
  reserve_units text not null default '0' check (reserve_units ~ '^[0-9]+$'),
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

create table public.members (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid references auth.users(id),
  display_name text not null,
  role text not null check (role in ('admin','solicitante','lector')),
  wallet text,                                -- required for admin
  unique (org_id, user_id),
  constraint members_admin_has_wallet check (role <> 'admin' or wallet is not null)
);

create table public.funds (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  description text,
  public_report boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.incomes (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  fund_id uuid references public.funds(id),   -- null = unassigned
  chain_signature text not null,
  amount_units text not null check (amount_units ~ '^[0-9]+$'),
  from_address text,
  payer_label text,
  detected_at timestamptz not null default now(),
  assigned_at timestamptz,
  unique (org_id, chain_signature)
);

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations(id) on delete cascade,
  fund_id uuid not null references public.funds(id),
  requester_id uuid not null references public.members(id),
  concept text not null,
  amount_units text not null check (amount_units ~ '^[0-9]+$'),
  payout_address text not null,
  receipt_path text,
  receipt_sha256 text,
  ai_extraction jsonb,
  ai_status text not null default 'pendiente' check (ai_status in ('pendiente','ok','error','manual')),
  category text,
  status text not null default 'solicitado' check (status in ('solicitado','propuesto','aprobado','pagado','rechazado')),
  created_at timestamptz not null default now()
);

create table public.proposals (
  id uuid primary key default gen_random_uuid(),
  expense_id uuid not null unique references public.expenses(id),
  chain_ref text not null,
  chain_payload jsonb,
  status text not null default 'activa' check (status in ('activa','aprobada','ejecutada','rechazada','fallida')),
  execute_signature text,
  verified_at timestamptz,
  created_by uuid references public.members(id),
  created_at timestamptz not null default now()
);

create table public.signatures (               -- reserved for chains with off-chain signatures (Stellar)
  id uuid primary key default gen_random_uuid(),
  proposal_id uuid not null references public.proposals(id) on delete cascade,
  signer text not null,
  signature text not null,
  created_at timestamptz not null default now(),
  unique (proposal_id, signer)
);

create table public.events (                   -- write-only audit log
  id bigint generated always as identity primary key,
  org_id uuid not null references public.organizations(id) on delete cascade,
  actor text,
  type text not null,
  payload jsonb,
  created_at timestamptz not null default now()
);

-- one organization per multisig: another member of the same multisig cannot register a duplicate
create unique index organizations_chain_multisig_key on public.organizations (chain, multisig_ref);
create index on public.members (user_id);
create index on public.members (org_id);
create index on public.expenses (org_id, status);
create index on public.expenses (fund_id);
create index on public.incomes (org_id, fund_id);
create index on public.events (org_id, created_at);

-- ---------------------------------------------------------------- helpers (security definer: they read members without recursing into its RLS)
create function public.member_role(_org uuid) returns text
  language sql stable security definer set search_path = '' as $$
  select m.role from public.members m where m.org_id = _org and m.user_id = auth.uid() limit 1
$$;
create function public.is_member(_org uuid) returns boolean
  language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.members m where m.org_id = _org and m.user_id = auth.uid())
$$;
create function public.is_admin(_org uuid) returns boolean
  language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.members m where m.org_id = _org and m.user_id = auth.uid() and m.role = 'admin')
$$;
create function public.my_member_id(_org uuid) returns uuid
  language sql stable security definer set search_path = '' as $$
  select m.id from public.members m where m.org_id = _org and m.user_id = auth.uid() limit 1
$$;
-- 'org_id/expense_id/file' -> org id (null if the path is malformed)
create function public.receipt_org(_name text) returns uuid
  language plpgsql immutable set search_path = '' as $$
begin
  return split_part(_name, '/', 1)::uuid;
exception when others then return null;
end $$;
create function public.receipt_expense(_name text) returns uuid
  language plpgsql immutable set search_path = '' as $$
begin
  return split_part(_name, '/', 2)::uuid;
exception when others then return null;
end $$;

-- Org + first admin in one atomic step. Clients cannot insert into organizations/members directly.
create function public.create_organization(
  _name text, _chain text, _multisig_ref text, _treasury_address text, _asset jsonb, _threshold int,
  _display_name text, _wallet text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare _uid uuid := auth.uid(); _org uuid;
begin
  if _uid is null then raise exception 'not authenticated' using errcode = '28000'; end if;
  insert into public.organizations (name, chain, multisig_ref, treasury_address, asset, threshold, created_by)
  values (_name, _chain, _multisig_ref, _treasury_address, _asset, _threshold, _uid)
  returning id into _org;
  insert into public.members (org_id, user_id, display_name, role, wallet)
  values (_org, _uid, _display_name, 'admin', _wallet);
  insert into public.events (org_id, actor, type, payload)
  values (_org, _uid::text, 'organization.created', jsonb_build_object('multisig_ref', _multisig_ref));
  return _org;
end $$;
revoke all on function public.create_organization(text,text,text,text,jsonb,int,text,text) from public, anon;
grant execute on function public.create_organization(text,text,text,text,jsonb,int,text,text) to authenticated;
grant execute on function public.member_role(uuid), public.is_member(uuid), public.is_admin(uuid),
  public.my_member_id(uuid), public.receipt_org(text), public.receipt_expense(text) to authenticated;

-- ---------------------------------------------------------------- guard triggers (defense in depth; the server verifier uses service_role)
create function public.is_service() returns boolean language sql stable set search_path = '' as $$
  select coalesce(auth.role(), '') = 'service_role'
$$;

create function public.guard_organizations() returns trigger language plpgsql set search_path = '' as $$
begin
  if not public.is_service() and (new.chain, new.multisig_ref, new.treasury_address, new.asset, new.threshold, new.created_by)
     is distinct from (old.chain, old.multisig_ref, old.treasury_address, old.asset, old.threshold, old.created_by) then
    raise exception 'chain configuration of an organization is immutable';
  end if;
  return new;
end $$;
create trigger organizations_guard before update on public.organizations for each row execute function public.guard_organizations();

create function public.guard_incomes() returns trigger language plpgsql set search_path = '' as $$
begin
  if not public.is_service() and (new.org_id, new.chain_signature, new.amount_units, new.from_address, new.detected_at)
     is distinct from (old.org_id, old.chain_signature, old.amount_units, old.from_address, old.detected_at) then
    raise exception 'only the assignment (fund, payer label) of an income can be edited';
  end if;
  if new.fund_id is distinct from old.fund_id and new.fund_id is not null and new.assigned_at is null then
    new.assigned_at := now();
  end if;
  return new;
end $$;
create trigger incomes_guard before update on public.incomes for each row execute function public.guard_incomes();

create function public.guard_expenses() returns trigger language plpgsql set search_path = '' as $$
begin
  if not public.is_service() then
    if new.status = 'pagado' and old.status is distinct from 'pagado' then
      raise exception 'only the server verifier can mark an expense as paid';
    end if;
    if old.status in ('pagado','rechazado') then
      raise exception 'expense is in a final state (%)', old.status;
    end if;
    if (new.org_id, new.requester_id, new.fund_id) is distinct from (old.org_id, old.requester_id, old.fund_id) then
      raise exception 'org, fund and requester of an expense cannot change';
    end if;
  end if;
  return new;
end $$;
create trigger expenses_guard before update on public.expenses for each row execute function public.guard_expenses();

create function public.guard_proposals() returns trigger language plpgsql set search_path = '' as $$
begin
  if not public.is_service() and (new.execute_signature is distinct from old.execute_signature
     or new.verified_at is distinct from old.verified_at) then
    raise exception 'execution signature and verification are set only by the server verifier';
  end if;
  return new;
end $$;
create trigger proposals_guard before update on public.proposals for each row execute function public.guard_proposals();

create function public.events_append_only() returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'events is append-only';
end $$;
create trigger events_no_update before update or delete on public.events for each row execute function public.events_append_only();

-- ---------------------------------------------------------------- row level security
alter table public.organizations enable row level security;
alter table public.members       enable row level security;
alter table public.funds         enable row level security;
alter table public.incomes       enable row level security;
alter table public.expenses      enable row level security;
alter table public.proposals     enable row level security;
alter table public.signatures    enable row level security;
alter table public.events        enable row level security;

revoke all on all tables in schema public from anon;

-- organizations: members read; admins edit (name, reserve); creation only through create_organization()
create policy organizations_select on public.organizations for select to authenticated using (public.is_member(id));
create policy organizations_update on public.organizations for update to authenticated
  using (public.is_admin(id)) with check (public.is_admin(id));

-- members: members read the roster; admins manage it
create policy members_select on public.members for select to authenticated using (public.is_member(org_id));
create policy members_admin_insert on public.members for insert to authenticated with check (public.is_admin(org_id));
create policy members_admin_update on public.members for update to authenticated
  using (public.is_admin(org_id)) with check (public.is_admin(org_id));
create policy members_admin_delete on public.members for delete to authenticated using (public.is_admin(org_id));

-- funds: members read; admins write
create policy funds_select on public.funds for select to authenticated using (public.is_member(org_id));
create policy funds_admin_insert on public.funds for insert to authenticated with check (public.is_admin(org_id));
create policy funds_admin_update on public.funds for update to authenticated
  using (public.is_admin(org_id)) with check (public.is_admin(org_id));

-- incomes: members read; admins assign (insert comes from the server sync with service_role)
create policy incomes_select on public.incomes for select to authenticated using (public.is_member(org_id));
create policy incomes_admin_update on public.incomes for update to authenticated
  using (public.is_admin(org_id))
  with check (public.is_admin(org_id)
    and (fund_id is null or exists (select 1 from public.funds f where f.id = fund_id and f.org_id = incomes.org_id)));

-- expenses: admin and lector read all of the org; a solicitante reads only their own
create policy expenses_select on public.expenses for select to authenticated using (
  public.member_role(org_id) in ('admin','lector')
  or (public.member_role(org_id) = 'solicitante' and requester_id = public.my_member_id(org_id))
);
create policy expenses_insert on public.expenses for insert to authenticated with check (
  public.member_role(org_id) in ('admin','solicitante')
  and requester_id = public.my_member_id(org_id)
  and status = 'solicitado'
  and exists (select 1 from public.funds f where f.id = fund_id and f.org_id = expenses.org_id)
);
create policy expenses_admin_update on public.expenses for update to authenticated
  using (public.is_admin(org_id)) with check (public.is_admin(org_id));
create policy expenses_requester_update on public.expenses for update to authenticated
  using (public.member_role(org_id) = 'solicitante' and requester_id = public.my_member_id(org_id) and status = 'solicitado')
  with check (requester_id = public.my_member_id(org_id) and status = 'solicitado');

-- proposals / signatures: visible when the expense is visible; written by admins
create policy proposals_select on public.proposals for select to authenticated
  using (exists (select 1 from public.expenses e where e.id = expense_id));
create policy proposals_admin_insert on public.proposals for insert to authenticated
  with check (exists (select 1 from public.expenses e where e.id = expense_id and public.is_admin(e.org_id)));
create policy proposals_admin_update on public.proposals for update to authenticated
  using (exists (select 1 from public.expenses e where e.id = expense_id and public.is_admin(e.org_id)))
  with check (exists (select 1 from public.expenses e where e.id = expense_id and public.is_admin(e.org_id)));
create policy signatures_select on public.signatures for select to authenticated
  using (exists (select 1 from public.proposals p where p.id = proposal_id));
create policy signatures_admin_insert on public.signatures for insert to authenticated
  with check (exists (select 1 from public.proposals p join public.expenses e on e.id = p.expense_id
                      where p.id = proposal_id and public.is_admin(e.org_id)));

-- events: insert + select for members of the org. No update or delete policy (and a trigger blocks it for everyone).
create policy events_select on public.events for select to authenticated using (public.is_member(org_id));
create policy events_insert on public.events for insert to authenticated with check (public.is_member(org_id));

-- ---------------------------------------------------------------- storage: private bucket `receipts`, paths org_id/expense_id/file
insert into storage.buckets (id, name, public) values ('receipts', 'receipts', false)
  on conflict (id) do update set public = false;

create policy receipts_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'receipts'
  and public.member_role(public.receipt_org(name)) in ('admin','solicitante')
  and exists (
    select 1 from public.expenses e
    where e.id = public.receipt_expense(name) and e.org_id = public.receipt_org(name)
      and (public.is_admin(e.org_id) or e.requester_id = public.my_member_id(e.org_id))
  )
);
create policy receipts_select on storage.objects for select to authenticated using (
  bucket_id = 'receipts'
  and (
    public.member_role(public.receipt_org(name)) in ('admin','lector')
    or exists (
      select 1 from public.expenses e
      where e.id = public.receipt_expense(name) and e.org_id = public.receipt_org(name)
        and e.requester_id = public.my_member_id(e.org_id)
    )
  )
);
