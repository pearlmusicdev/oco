-- OCO lyrics workflow: save a private draft first, then explicitly sync to Clear.
-- Apply to the shared KiKi / Hrmnx Supabase project.

begin;

alter table public.oco_release_tracks
  add column if not exists lyrics_draft jsonb not null default '[]'::jsonb,
  add column if not exists lyrics_draft_updated_at timestamptz,
  add column if not exists lyrics_synced_at timestamptz;

update public.oco_release_tracks
set lyrics_draft=synced_lyrics,
    lyrics_draft_updated_at=coalesce(lyrics_updated_at,created_at),
    lyrics_synced_at=coalesce(lyrics_synced_at,lyrics_updated_at,created_at)
where lyrics_draft='[]'::jsonb and synced_lyrics<>'[]'::jsonb;

update public.oco_release_tracks
set lyrics_synced_at=coalesce(lyrics_synced_at,lyrics_updated_at,created_at)
where lyrics_source='oco' and synced_lyrics<>'[]'::jsonb;

create or replace function public.oco_sync_clear_track_lyrics()
returns trigger
language plpgsql
security definer
set search_path=public,pg_temp
as $function$
begin
  update public.in_music_home_songs
  set synced_lyrics=new.synced_lyrics
  where oco_track_id=new.id
    and exists (
      select 1
      from public.oco_releases r
      where r.id=new.release_id
        and r.status='distributed'
    );
  return new;
end
$function$;

-- Trigger-only function: do not expose it as a callable RPC.
revoke execute on function public.oco_sync_clear_track_lyrics()
  from public,anon,authenticated;

notify pgrst,'reload schema';
commit;
