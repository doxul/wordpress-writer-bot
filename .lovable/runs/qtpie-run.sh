#!/bin/bash
# Sequential QTPie Listicle 2027 batch jobs of 100 topics after the first 20.
LOG=/dev-server/.lovable/runs/qtpie-jobs.log
OFFSET=20
while [ $OFFSET -lt 1243 ]; do
  ID=$(psql -tAc "insert into bulk_generation_jobs (user_id, site_id, template_id, ai_provider, ai_model, auto_publish, status, topics, total_count, current_index, completed_posts, failed_posts, style_color, schedule_first_immediate, schedule_interval_hours, schedule_interval_minutes, skip_duplicate_check, use_batch, use_research, heartbeat_at) select 'f27ec7fe-66ba-4bf8-84bf-f3fe7754707f','afe916b7-d3ee-4c48-85a0-a6ca50f8ce68','b58c2d2d-3d19-4e46-85dd-669d4d230bf1','deepinfra','llama-only',true,'running', jsonb_agg(jsonb_build_object('name',name,'is_skip',true,'keywords','[]'::jsonb) order by sort_order, created_at), count(*),0,'[]','[]','#F2545B',true,0,0,false,false,false, now()-interval '1 hour' from (select * from topics where site_id='afe916b7-d3ee-4c48-85a0-a6ca50f8ce68' order by sort_order, created_at offset $OFFSET limit 100) t returning id" | head -1)
  echo "$(date -u +%FT%T) offset=$OFFSET job=$ID" >> $LOG
  [ -z "$ID" ] && { echo "insert failed" >> $LOG; exit 1; }
  while true; do
    sleep 60
    S=$(psql -tAc "select status||' '||coalesce(batch_phase,'-')||' '||jsonb_array_length(completed_posts)||'/'||jsonb_array_length(failed_posts) from bulk_generation_jobs where id='$ID'")
    echo "$(date -u +%FT%T) $ID $S" >> $LOG
    case "$S" in completed*|failed*|cancelled*) break;; paused*) echo "PAUSED stop" >> $LOG; exit 2;; esac
  done
  OFFSET=$((OFFSET+100))
done
echo "ALL DONE" >> $LOG
