-- Way back for apply.sql (batch 2027-01-addresses). Safe to run twice.
UPDATE activities SET
  address = json_extract((SELECT before_json FROM catalogue_cleanup_backup b WHERE b.activity_id = activities.id AND b.batch = '2027-01-addresses'), '$.address'),
  lat = json_extract((SELECT before_json FROM catalogue_cleanup_backup b WHERE b.activity_id = activities.id AND b.batch = '2027-01-addresses'), '$.lat'),
  lng = json_extract((SELECT before_json FROM catalogue_cleanup_backup b WHERE b.activity_id = activities.id AND b.batch = '2027-01-addresses'), '$.lng'),
  updated_at = json_extract((SELECT before_json FROM catalogue_cleanup_backup b WHERE b.activity_id = activities.id AND b.batch = '2027-01-addresses'), '$.updated_at')
WHERE id IN (SELECT activity_id FROM catalogue_cleanup_backup WHERE batch = '2027-01-addresses');
