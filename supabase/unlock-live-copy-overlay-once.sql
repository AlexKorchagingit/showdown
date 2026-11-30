-- One-off: re-enable series overlay on open public nights left at overlay_per_head = 0
-- (tournament copies). Safe to re-run. Prefer the matching migration when applying schema.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

update public.tournaments
set overlay_per_head = null,
    overlay_base = null
where overlay_per_head = 0
  and coalesce(hidden, false) = false
  and coalesce(is_closed, false) = false
  and coalesce(results_entered, false) = false
  and coalesce(rubies_distributed, false) = false;

commit;
