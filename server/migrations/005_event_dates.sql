update hk_settings
set data = data || '{"startsAt":"2027-01-19T09:00:00+05:30","endsAt":"2027-01-20T09:00:00+05:30","dateLabel":"January 19–20, 2027"}'::jsonb
where id = 1 and data->>'edition' = '2027';
