-- Organisers' decision, 31 Dec 2026: Rs. 1199 per team, 3 to 4 members. Skipped if the fee was already changed in Settings.
update hk_settings
set data = data || jsonb_build_object(
  'fee', 1199, 'feeMode', 'per_team', 'teamMin', 3, 'teamMax', 4,
  'timeLabel', 'Day 1: 9 AM – 6 PM · Day 2: 9 AM – 4:30 PM'
)
where id = 1 and (data->>'fee')::numeric = 199 and data->>'feeMode' = 'per_member';
