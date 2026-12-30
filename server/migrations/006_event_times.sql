update hk_settings
set data = data || jsonb_build_object('timeLabel', 'Day 1 opening 09:00 · Day 2 closing 09:00 IST')
where id = 1 and data->>'edition' = '2027'
  and data->>'timeLabel' = 'Reporting 8:00 AM · Opening ceremony 9:00 AM';
