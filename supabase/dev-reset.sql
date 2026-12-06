-- DEV ONLY. Drops everything the SameHere migration created so 0001_init.sql can be applied again from scratch.
-- Destroys all SameHere data in this Supabase project. Do not run it on anything you want to keep.
drop table if exists public.invites, public.pending_invites, public.signatures, public.proposals, public.expenses, public.incomes, public.funds,
  public.members, public.events, public.wallet_nonces, public.organizations cascade;
drop function if exists public.create_organization(uuid,text,text,text,text,jsonb,int,text,text);
drop function if exists public.create_organization(text,text,text,text,jsonb,int,text,text);
drop function if exists public.claim_admin(uuid,uuid,text,text);
drop function if exists public.issue_wallet_nonce(uuid,text,text,int);
drop function if exists public.purge_demo_organization(uuid);
drop function if exists public.has_pending_invite(), public.accept_invites_for_user(uuid), public.approve_invite(uuid,uuid), public.invite_account_status(text[]), public.email_is_member(uuid,text), public.accept_app_invite(uuid,uuid), public.accept_admin_invite(uuid,uuid);
drop function if exists public.register_proposal(uuid,text,jsonb,uuid);
drop function if exists public.advance_expense(uuid,text,text);
drop function if exists public.mark_expense_paid(uuid,text,timestamptz);
drop function if exists public.consume_wallet_nonce(uuid,text,text,text);
drop function if exists public.member_role(uuid), public.is_member(uuid), public.is_admin(uuid), public.my_member_id(uuid),
  public.receipt_org(text), public.receipt_expense(text), public.is_service(),
  public.guard_organizations(), public.guard_incomes(), public.guard_expenses(), public.guard_proposals(),
  public.guard_members(), public.events_append_only();
drop policy if exists receipts_insert on storage.objects;
drop policy if exists receipts_select on storage.objects;
