-- 연애 예측 이벤트 마감일 동기화
-- 시즌의 마지막 방송일을 입력하면 그 전날 23:59:59 (Asia/Seoul)에 이벤트가 마감됩니다.
create or replace function public.sync_prediction_event_deadline_from_season()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.broadcast_end_date is distinct from old.broadcast_end_date then
    update public.prediction_events
    set closes_at = case
      when new.broadcast_end_date is null then null
      else (new.broadcast_end_date::timestamp at time zone 'Asia/Seoul') - interval '1 second'
    end,
    updated_at = now()
    where season_id = new.id;
  end if;
  return new;
end;
$$;

revoke all on function public.sync_prediction_event_deadline_from_season() from public, anon, authenticated;

drop trigger if exists trg_sync_prediction_event_deadline on public.seasons;
create trigger trg_sync_prediction_event_deadline
after update of broadcast_end_date on public.seasons
for each row
execute function public.sync_prediction_event_deadline_from_season();
