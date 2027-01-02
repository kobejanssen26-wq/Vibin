-- Way back for apply.sql (batch 2027-01-parks). Safe to run twice.
UPDATE activities SET
  active = json_extract((SELECT before_json FROM catalogue_cleanup_backup b WHERE b.activity_id = activities.id AND b.batch = '2027-01-parks'), '$.active'),
  status = json_extract((SELECT before_json FROM catalogue_cleanup_backup b WHERE b.activity_id = activities.id AND b.batch = '2027-01-parks'), '$.status'),
  city = json_extract((SELECT before_json FROM catalogue_cleanup_backup b WHERE b.activity_id = activities.id AND b.batch = '2027-01-parks'), '$.city'),
  location_label = json_extract((SELECT before_json FROM catalogue_cleanup_backup b WHERE b.activity_id = activities.id AND b.batch = '2027-01-parks'), '$.location_label'),
  address = json_extract((SELECT before_json FROM catalogue_cleanup_backup b WHERE b.activity_id = activities.id AND b.batch = '2027-01-parks'), '$.address'),
  lat = json_extract((SELECT before_json FROM catalogue_cleanup_backup b WHERE b.activity_id = activities.id AND b.batch = '2027-01-parks'), '$.lat'),
  lng = json_extract((SELECT before_json FROM catalogue_cleanup_backup b WHERE b.activity_id = activities.id AND b.batch = '2027-01-parks'), '$.lng'),
  website_url = json_extract((SELECT before_json FROM catalogue_cleanup_backup b WHERE b.activity_id = activities.id AND b.batch = '2027-01-parks'), '$.website_url'),
  provider_website = json_extract((SELECT before_json FROM catalogue_cleanup_backup b WHERE b.activity_id = activities.id AND b.batch = '2027-01-parks'), '$.provider_website'),
  description = json_extract((SELECT before_json FROM catalogue_cleanup_backup b WHERE b.activity_id = activities.id AND b.batch = '2027-01-parks'), '$.description'),
  short_description = json_extract((SELECT before_json FROM catalogue_cleanup_backup b WHERE b.activity_id = activities.id AND b.batch = '2027-01-parks'), '$.short_description'),
  description_source = json_extract((SELECT before_json FROM catalogue_cleanup_backup b WHERE b.activity_id = activities.id AND b.batch = '2027-01-parks'), '$.description_source'),
  description_checked_at = json_extract((SELECT before_json FROM catalogue_cleanup_backup b WHERE b.activity_id = activities.id AND b.batch = '2027-01-parks'), '$.description_checked_at'),
  opening_hours = json_extract((SELECT before_json FROM catalogue_cleanup_backup b WHERE b.activity_id = activities.id AND b.batch = '2027-01-parks'), '$.opening_hours'),
  category_id = json_extract((SELECT before_json FROM catalogue_cleanup_backup b WHERE b.activity_id = activities.id AND b.batch = '2027-01-parks'), '$.category_id'),
  subcategory = json_extract((SELECT before_json FROM catalogue_cleanup_backup b WHERE b.activity_id = activities.id AND b.batch = '2027-01-parks'), '$.subcategory'),
  image_url = json_extract((SELECT before_json FROM catalogue_cleanup_backup b WHERE b.activity_id = activities.id AND b.batch = '2027-01-parks'), '$.image_url'),
  image_source = json_extract((SELECT before_json FROM catalogue_cleanup_backup b WHERE b.activity_id = activities.id AND b.batch = '2027-01-parks'), '$.image_source'),
  image_attribution = json_extract((SELECT before_json FROM catalogue_cleanup_backup b WHERE b.activity_id = activities.id AND b.batch = '2027-01-parks'), '$.image_attribution'),
  image_is_generic = json_extract((SELECT before_json FROM catalogue_cleanup_backup b WHERE b.activity_id = activities.id AND b.batch = '2027-01-parks'), '$.image_is_generic'),
  web_status = json_extract((SELECT before_json FROM catalogue_cleanup_backup b WHERE b.activity_id = activities.id AND b.batch = '2027-01-parks'), '$.web_status'),
  web_checked_at = json_extract((SELECT before_json FROM catalogue_cleanup_backup b WHERE b.activity_id = activities.id AND b.batch = '2027-01-parks'), '$.web_checked_at'),
  updated_at = json_extract((SELECT before_json FROM catalogue_cleanup_backup b WHERE b.activity_id = activities.id AND b.batch = '2027-01-parks'), '$.updated_at')
WHERE id IN (SELECT activity_id FROM catalogue_cleanup_backup WHERE batch = '2027-01-parks');
DELETE FROM activity_audits WHERE activity_id IN (SELECT activity_id FROM catalogue_cleanup_backup WHERE batch = '2027-01-parks' AND audit_json IS NULL);
INSERT OR REPLACE INTO activity_audits (activity_id, outcome, rule, reason, confidence, issues, duplicate_of, hidden, previous_active, previous_status, source, decided_by, audited_at)
SELECT activity_id, json_extract(audit_json, '$.outcome'), json_extract(audit_json, '$.rule'), json_extract(audit_json, '$.reason'), json_extract(audit_json, '$.confidence'), json_extract(audit_json, '$.issues'), json_extract(audit_json, '$.duplicate_of'), json_extract(audit_json, '$.hidden'), json_extract(audit_json, '$.previous_active'), json_extract(audit_json, '$.previous_status'), json_extract(audit_json, '$.source'), json_extract(audit_json, '$.decided_by'), json_extract(audit_json, '$.audited_at')
  FROM catalogue_cleanup_backup WHERE batch = '2027-01-parks' AND audit_json IS NOT NULL;
