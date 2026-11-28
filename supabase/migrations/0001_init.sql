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
  wallet_verified_at timestamptz,             -- set only by the server after a signed proof of wallet control
  unique (org_id, user_id),
  -- An admin always has a wallet whose ownership was proven with a signature.
  constraint members_admin_wallet_proven check (role <> 'admin' or (wallet is not null and wallet_verified_at is not null))
);
create unique index members_org_wallet_key on public.members (org_id, wallet) where wallet is not null;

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
  block_time timestamptz,                     -- when the chain recorded the transfer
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

-- One-time challenges to prove control of a wallet. No client can read or write this table: only the
-- service-role functions below touch it.
create table public.wallet_nonces (
  nonce text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  wallet text not null,
  purpose text not null,
  issued_at timestamptz not null default now(),
  expires_at timestamptz not null,
  consumed_at timestamptz
);
create index on public.wallet_nonces (user_id, expires_at);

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
create unique index proposals_execute_signature_key on public.proposals (execute_signature) where execute_signature is not null;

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

-- The functions below are callable ONLY with the service role. The Next.js server calls them after it has
-- verified, against the chain and with a signed nonce, that the user controls a wallet that is a member
-- of the multisig. Letting `authenticated` call them would let any user skip those checks.
create function public.issue_wallet_nonce(_user uuid, _wallet text, _purpose text, _ttl_seconds int default 300)
  returns table (nonce text, issued_at timestamptz, expires_at timestamptz)
  language plpgsql security definer set search_path = '' as $$
declare _n text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if _user is null or coalesce(btrim(_wallet), '') = '' then raise exception 'user and wallet are required'; end if;
  delete from public.wallet_nonces w where w.user_id = _user and (w.consumed_at is not null or w.expires_at < now() - interval '1 day');
  if (select count(*) from public.wallet_nonces w where w.user_id = _user and w.consumed_at is null and w.expires_at > now()) >= 20 then
    raise exception 'too many pending challenges' using errcode = '54000';
  end if;
  return query
    insert into public.wallet_nonces (nonce, user_id, wallet, purpose, expires_at)
    values (_n, _user, _wallet, _purpose, now() + make_interval(secs => _ttl_seconds))
    returning wallet_nonces.nonce, wallet_nonces.issued_at, wallet_nonces.expires_at;
end $$;

-- One statement: it matches an unused, unexpired nonce of this user, wallet and purpose and burns it.
create function public.consume_wallet_nonce(_user uuid, _wallet text, _nonce text, _purpose text)
  returns table (issued_at timestamptz, expires_at timestamptz)
  language sql security definer set search_path = '' as $$
  update public.wallet_nonces w set consumed_at = now()
  where w.nonce = _nonce and w.user_id = _user and w.wallet = _wallet and w.purpose = _purpose
    and w.consumed_at is null and w.expires_at > now()
  returning w.issued_at, w.expires_at
$$;

-- Org + first admin in one atomic step.
create function public.create_organization(
  _user uuid, _name text, _chain text, _multisig_ref text, _treasury_address text, _asset jsonb, _threshold int,
  _display_name text, _wallet text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare _org uuid;
begin
  if _user is null then raise exception 'user is required' using errcode = '28000'; end if;
  insert into public.organizations (name, chain, multisig_ref, treasury_address, asset, threshold, created_by)
  values (_name, _chain, _multisig_ref, _treasury_address, _asset, _threshold, _user)
  returning id into _org;
  insert into public.members (org_id, user_id, display_name, role, wallet, wallet_verified_at)
  values (_org, _user, _display_name, 'admin', _wallet, now());
  insert into public.events (org_id, actor, type, payload)
  values (_org, _user::text, 'organization.created', jsonb_build_object('multisig_ref', _multisig_ref));
  return _org;
end $$;

-- A multisig member who proved control of their wallet becomes (or is upgraded to) an admin of the org.
create function public.claim_admin(_user uuid, _org uuid, _display_name text, _wallet text)
  returns uuid language plpgsql security definer set search_path = '' as $$
declare _id uuid;
begin
  if _user is null then raise exception 'user is required' using errcode = '28000'; end if;
  update public.members m
     set role = 'admin', wallet = _wallet, wallet_verified_at = now(), display_name = _display_name
   where m.org_id = _org and m.user_id = _user
   returning m.id into _id;
  if _id is null then
    insert into public.members (org_id, user_id, display_name, role, wallet, wallet_verified_at)
    values (_org, _user, _display_name, 'admin', _wallet, now()) returning id into _id;
  end if;
  insert into public.events (org_id, actor, type, payload)
  values (_org, _user::text, 'admin.claimed', jsonb_build_object('wallet', _wallet));
  return _id;
end $$;

revoke all on function public.issue_wallet_nonce(uuid,text,text,int), public.consume_wallet_nonce(uuid,text,text,text),
  public.create_organization(uuid,text,text,text,text,jsonb,int,text,text), public.claim_admin(uuid,uuid,text,text)
  from public, anon, authenticated;
grant execute on function public.issue_wallet_nonce(uuid,text,text,int), public.consume_wallet_nonce(uuid,text,text,text),
  public.create_organization(uuid,text,text,text,text,jsonb,int,text,text), public.claim_admin(uuid,uuid,text,text)
  to service_role;
grant execute on function public.member_role(uuid), public.is_member(uuid), public.is_admin(uuid),
  public.my_member_id(uuid), public.receipt_org(text), public.receipt_expense(text) to authenticated;

-- Chain-derived expense state. Each function is one atomic step and only the service role can run it.
create function public.register_proposal(_expense uuid, _chain_ref text, _payload jsonb, _created_by uuid)
  returns uuid language plpgsql security definer set search_path = '' as $$
declare _p uuid; _org uuid;
begin
  select e.org_id into _org from public.expenses e where e.id = _expense and e.status = 'solicitado' for update;
  if _org is null then raise exception 'the expense is not a pending request'; end if;
  if exists (select 1 from public.proposals p join public.expenses e2 on e2.id = p.expense_id where e2.org_id = _org and p.chain_ref = _chain_ref) then
    raise exception 'that on-chain proposal is already registered for another request' using errcode = '23505';
  end if;
  insert into public.proposals (expense_id, chain_ref, chain_payload, created_by) values (_expense, _chain_ref, _payload, _created_by) returning id into _p;
  update public.expenses set status = 'propuesto' where id = _expense;
  insert into public.events (org_id, actor, type, payload) values (_org, _created_by::text, 'proposal.registered', jsonb_build_object('expense_id', _expense, 'chain_ref', _chain_ref));
  return _p;
end $$;

-- Only the transitions the chain can cause: approved, or rejected (never paid: that is mark_expense_paid).
create function public.advance_expense(_expense uuid, _from text, _to text)
  returns boolean language plpgsql security definer set search_path = '' as $$
declare _n int;
begin
  if (_from, _to) not in (('propuesto','aprobado'), ('propuesto','rechazado'), ('aprobado','rechazado')) then
    raise exception 'transition % -> % is not allowed', _from, _to;
  end if;
  update public.expenses set status = _to where id = _expense and status = _from;
  get diagnostics _n = row_count;
  if _n = 1 then
    update public.proposals set status = case _to when 'aprobado' then 'aprobada' else 'rechazada' end where expense_id = _expense;
  end if;
  return _n = 1;
end $$;

-- The only way to reach 'pagado': proposal executed + verified and expense paid, in one transaction.
create function public.mark_expense_paid(_expense uuid, _signature text, _verified_at timestamptz)
  returns boolean language plpgsql security definer set search_path = '' as $$
declare _org uuid; _n int;
begin
  select e.org_id into _org from public.expenses e where e.id = _expense and e.status = 'aprobado' for update;
  if _org is null then raise exception 'the expense is not approved, so it cannot be marked as paid'; end if;
  update public.proposals set status = 'ejecutada', execute_signature = _signature, verified_at = _verified_at where expense_id = _expense;
  get diagnostics _n = row_count;
  if _n <> 1 then raise exception 'the expense has no proposal'; end if;
  update public.expenses set status = 'pagado' where id = _expense;
  insert into public.events (org_id, actor, type, payload) values (_org, 'verifier', 'payment.verified', jsonb_build_object('expense_id', _expense, 'signature', _signature));
  return true;
end $$;

revoke all on function public.register_proposal(uuid,text,jsonb,uuid), public.advance_expense(uuid,text,text), public.mark_expense_paid(uuid,text,timestamptz) from public, anon, authenticated;
grant execute on function public.register_proposal(uuid,text,jsonb,uuid), public.advance_expense(uuid,text,text), public.mark_expense_paid(uuid,text,timestamptz) to service_role;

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
  if not public.is_service() and (new.org_id, new.chain_signature, new.amount_units, new.from_address, new.detected_at, new.block_time)
     is distinct from (old.org_id, old.chain_signature, old.amount_units, old.from_address, old.detected_at, old.block_time) then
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
    -- A client can only decline a pending request. Proposed, approved and paid are facts read from the chain.
    if new.status is distinct from old.status and not (old.status = 'solicitado' and new.status = 'rechazado') then
      raise exception 'status % -> % is changed only by the server', old.status, new.status;
    end if;
    if (new.org_id, new.requester_id, new.fund_id) is distinct from (old.org_id, old.requester_id, old.fund_id) then
      raise exception 'org, fund and requester of an expense cannot change';
    end if;
    -- The receipt hash is computed by the server from the stored bytes; a client must not be able to write it.
    if (new.receipt_path, new.receipt_sha256, new.ai_status) is distinct from (old.receipt_path, old.receipt_sha256, old.ai_status) then
      raise exception 'receipt_path, receipt_sha256 and ai_status are set only by the server';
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

create function public.guard_members() returns trigger language plpgsql set search_path = '' as $$
begin
  if not public.is_service() then
    if new.wallet_verified_at is not null then
      raise exception 'wallet_verified_at is set only by the server after a signed proof';
    end if;
    if tg_op = 'UPDATE' and (new.user_id is distinct from old.user_id or new.org_id is distinct from old.org_id) then
      raise exception 'user and organization of a member cannot change';
    end if;
  end if;
  return new;
end $$;
create trigger members_guard before insert or update on public.members for each row execute function public.guard_members();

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
alter table public.wallet_nonces enable row level security;   -- no policies: service role only

revoke all on all tables in schema public from anon;
revoke all on public.wallet_nonces from authenticated;

-- organizations: members read; admins edit (name, reserve); creation only through create_organization()
create policy organizations_select on public.organizations for select to authenticated using (public.is_member(id));
create policy organizations_update on public.organizations for update to authenticated
  using (public.is_admin(id)) with check (public.is_admin(id));

-- members: members read the roster; admins manage it
create policy members_select on public.members for select to authenticated using (public.is_member(org_id));
-- Admins can never be created, changed or removed from the client: that goes through claim_admin() (service role).
create policy members_admin_insert on public.members for insert to authenticated
  with check (public.is_admin(org_id) and role <> 'admin');
create policy members_admin_update on public.members for update to authenticated
  using (public.is_admin(org_id) and role <> 'admin') with check (public.is_admin(org_id) and role <> 'admin');
create policy members_admin_delete on public.members for delete to authenticated
  using (public.is_admin(org_id) and role <> 'admin');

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
  and receipt_path is null and receipt_sha256 is null and ai_status = 'pendiente'
  and exists (select 1 from public.funds f where f.id = fund_id and f.org_id = expenses.org_id)
);
create policy expenses_admin_update on public.expenses for update to authenticated
  using (public.is_admin(org_id)) with check (public.is_admin(org_id));
create policy expenses_requester_update on public.expenses for update to authenticated
  using (public.member_role(org_id) = 'solicitante' and requester_id = public.my_member_id(org_id) and status = 'solicitado')
  with check (requester_id = public.my_member_id(org_id) and status = 'solicitado');

-- proposals / signatures: visible when the expense is visible. They are written ONLY by the server (service role),
-- after it has checked on the chain that the proposal pays exactly what the expense says.
create policy proposals_select on public.proposals for select to authenticated
  using (exists (select 1 from public.expenses e where e.id = expense_id));
create policy signatures_select on public.signatures for select to authenticated
  using (exists (select 1 from public.proposals p where p.id = proposal_id));

-- events: insert + select for members of the org. No update or delete policy (and a trigger blocks it for everyone).
create policy events_select on public.events for select to authenticated using (public.is_member(org_id));
create policy events_insert on public.events for insert to authenticated with check (public.is_member(org_id));

-- ---------------------------------------------------------------- storage: private bucket `receipts`, paths org_id/expense_id/file
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('receipts', 'receipts', false, 5242880, array['image/jpeg','image/png','application/pdf'])
  on conflict (id) do update set public = false, file_size_limit = 5242880,
    allowed_mime_types = array['image/jpeg','image/png','application/pdf'];

create policy receipts_insert on storage.objects for insert to authenticated with check (
  bucket_id = 'receipts'
  and public.member_role(public.receipt_org(name)) in ('admin','solicitante')
  and exists (
    select 1 from public.expenses e
    where e.id = public.receipt_expense(name) and e.org_id = public.receipt_org(name)
      and e.status = 'solicitado' and e.receipt_sha256 is null          -- only a pending request without a receipt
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
