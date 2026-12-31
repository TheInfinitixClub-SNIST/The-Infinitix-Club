-- Keep previously submitted entries and receipts intact.
update hk_settings
set data = data || jsonb_build_object(
  'ideathon', false,
  'startsAt', '2027-01-19T09:00:00+05:30',
  'endsAt', '2027-01-20T16:30:00+05:30',
  'dateLabel', 'January 19–20, 2027',
  'timeLabel', 'Day 1 09:00–18:00 · Day 2 09:00–16:30 IST',
  'tagline', 'Build a working prototype with your team over two days at SNIST.'
)
where id = 1 and data->>'edition' = '2027';
