-- ============================================================================
-- 0008 · chat helpers. Rooms are started through one function so the creator
-- is always a member and only active staff can be added. Message edits may
-- only change the text (never the room, sender or card).
-- ============================================================================
create or replace function public.start_conversation(
  p_kind text, p_title text, p_member_ids uuid[], p_record_type text default null, p_record_id uuid default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare conv uuid; existing uuid; other uuid;
begin
  if not (public.has_permission('chat','edit') and public.mfa_satisfied()) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_kind not in ('group','direct','record') then raise exception 'Invalid room type'; end if;
  if p_kind = 'direct' then
    if coalesce(array_length(p_member_ids, 1), 0) <> 1 then raise exception 'A direct message has one other person'; end if;
    other := p_member_ids[1];
    select c.id into existing from public.conversations c
     where c.kind = 'direct'
       and exists (select 1 from public.conversation_members m where m.conversation_id = c.id and m.user_id = auth.uid())
       and exists (select 1 from public.conversation_members m where m.conversation_id = c.id and m.user_id = other)
     limit 1;
    if existing is not null then return existing; end if;
  end if;
  insert into public.conversations(kind, title, record_type, record_id)
  values (p_kind, left(nullif(trim(p_title), ''), 120), p_record_type, p_record_id) returning id into conv;
  insert into public.conversation_members(conversation_id, user_id)
  select conv, p.user_id from public.profiles p
   where p.active and (p.user_id = auth.uid() or p.user_id = any(p_member_ids))
  on conflict do nothing;
  return conv;
end $$;
revoke all on function public.start_conversation(text, text, uuid[], text, uuid) from public, anon;
grant execute on function public.start_conversation(text, text, uuid[], text, uuid) to authenticated;

create or replace function public.add_conversation_member(p_conv uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (public.is_member(p_conv) and public.has_permission('chat','edit') and public.mfa_satisfied()) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if (select kind from public.conversations where id = p_conv) = 'direct' then raise exception 'Start a group to add people'; end if;
  insert into public.conversation_members(conversation_id, user_id)
  select p_conv, user_id from public.profiles where user_id = p_user and active
  on conflict do nothing;
  insert into public.messages(conversation_id, sender_id, kind, body)
  values (p_conv, null, 'system', (select full_name from public.profiles where user_id = p_user) || ' was added');
end $$;
revoke all on function public.add_conversation_member(uuid, uuid) from public, anon;
grant execute on function public.add_conversation_member(uuid, uuid) to authenticated;

create or replace function public.guard_message_edit() returns trigger
language plpgsql as $$
begin
  if new.conversation_id <> old.conversation_id or new.sender_id is distinct from old.sender_id
     or new.kind <> old.kind or new.payload <> old.payload or new.created_at <> old.created_at then
    raise exception 'Only the message text can be edited';
  end if;
  if new.body is distinct from old.body then
    new.edited_at := now();
    new.translations := '{}'::jsonb;
  end if;
  return new;
end $$;
drop trigger if exists messages_guard_edit on public.messages;
create trigger messages_guard_edit before update on public.messages for each row execute function public.guard_message_edit();

-- People directory for picking chat members (names only, active staff).
create or replace function public.chat_directory() returns table (user_id uuid, full_name text)
language sql stable security definer set search_path = public as $$
  select p.user_id, p.full_name from public.profiles p
   where p.active and public.has_permission('chat','view') order by p.full_name
$$;
revoke all on function public.chat_directory() from public, anon;
grant execute on function public.chat_directory() to authenticated;
