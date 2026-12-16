-- M13 simulation mode, part 2: simulated messages do not use up the ONE daily limit (they cost nothing and reach nobody).
-- For real email and WhatsApp the count and the limit are exactly as in 20261214000100.
-- (Found while trying the simulator: the shared test project had already counted 185 messages that day, over the default of 100.)
create or replace function private.messages_sent_today()
returns int language sql stable security definer set search_path = '' as
$$
  with d as (select date_trunc('day', now() at time zone 'utc') at time zone 'utc' as t)
  select ((select count(*) from public.deliveries x, d where x.result::text in ('sent', 'pending') and x.attempted_at >= d.t and x.provider <> 'simulation')
        + (select count(*) from public.whatsapp_outbound o, d where o.result in ('sent', 'pending') and o.created_at >= d.t and o.provider <> 'simulation'))::int
$$;
