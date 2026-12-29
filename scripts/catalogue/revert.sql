-- Put the catalogue back as it was before the clean-up of batch 2026-12 (see docs/catalogue.md). Nothing was ever deleted: this reads the copies in
-- catalogue_cleanup_backup, restores every row they cover, restores the audit rows, switches the new activities off and brings the old category list back.
--
--   npx wrangler d1 execute vibin-db --remote --file=scripts/catalogue/revert.sql
--
-- (Ask first and note the D1 Time Travel bookmark: `npx wrangler d1 time-travel info vibin-db`. This file is safe to run twice.)

UPDATE activities SET
  active            = json_extract((SELECT before_json FROM catalogue_cleanup_backup b WHERE b.activity_id = activities.id AND b.batch = '2026-12'), '$.active'),
  status            = json_extract((SELECT before_json FROM catalogue_cleanup_backup b WHERE b.activity_id = activities.id AND b.batch = '2026-12'), '$.status'),
  category_id       = json_extract((SELECT before_json FROM catalogue_cleanup_backup b WHERE b.activity_id = activities.id AND b.batch = '2026-12'), '$.category_id'),
  subcategory       = json_extract((SELECT before_json FROM catalogue_cleanup_backup b WHERE b.activity_id = activities.id AND b.batch = '2026-12'), '$.subcategory'),
  min_age           = json_extract((SELECT before_json FROM catalogue_cleanup_backup b WHERE b.activity_id = activities.id AND b.batch = '2026-12'), '$.min_age'),
  image_url         = json_extract((SELECT before_json FROM catalogue_cleanup_backup b WHERE b.activity_id = activities.id AND b.batch = '2026-12'), '$.image_url'),
  image_source      = json_extract((SELECT before_json FROM catalogue_cleanup_backup b WHERE b.activity_id = activities.id AND b.batch = '2026-12'), '$.image_source'),
  image_attribution = json_extract((SELECT before_json FROM catalogue_cleanup_backup b WHERE b.activity_id = activities.id AND b.batch = '2026-12'), '$.image_attribution'),
  image_is_generic  = json_extract((SELECT before_json FROM catalogue_cleanup_backup b WHERE b.activity_id = activities.id AND b.batch = '2026-12'), '$.image_is_generic'),
  short_description = json_extract((SELECT before_json FROM catalogue_cleanup_backup b WHERE b.activity_id = activities.id AND b.batch = '2026-12'), '$.short_description'),
  description_source = json_extract((SELECT before_json FROM catalogue_cleanup_backup b WHERE b.activity_id = activities.id AND b.batch = '2026-12'), '$.description_source'),
  website_url       = json_extract((SELECT before_json FROM catalogue_cleanup_backup b WHERE b.activity_id = activities.id AND b.batch = '2026-12'), '$.website_url'),
  provider_website  = json_extract((SELECT before_json FROM catalogue_cleanup_backup b WHERE b.activity_id = activities.id AND b.batch = '2026-12'), '$.provider_website'),
  web_status        = json_extract((SELECT before_json FROM catalogue_cleanup_backup b WHERE b.activity_id = activities.id AND b.batch = '2026-12'), '$.web_status'),
  web_checked_at    = json_extract((SELECT before_json FROM catalogue_cleanup_backup b WHERE b.activity_id = activities.id AND b.batch = '2026-12'), '$.web_checked_at'),
  updated_at        = unixepoch()
WHERE id IN (SELECT activity_id FROM catalogue_cleanup_backup WHERE batch = '2026-12');

-- the audit rows: the clean-up's own go, the ones that were there before come back
DELETE FROM activity_audits WHERE rule = 'catalogue_cleanup_2026_12';
INSERT OR REPLACE INTO activity_audits (activity_id, outcome, rule, reason, confidence, issues, duplicate_of, hidden, previous_active, previous_status, source, decided_by, audited_at)
SELECT activity_id, json_extract(audit_json, '$.outcome'), json_extract(audit_json, '$.rule'), json_extract(audit_json, '$.reason'), json_extract(audit_json, '$.confidence'),
       json_extract(audit_json, '$.issues'), json_extract(audit_json, '$.duplicate_of'), json_extract(audit_json, '$.hidden'), json_extract(audit_json, '$.previous_active'),
       json_extract(audit_json, '$.previous_status'), json_extract(audit_json, '$.source'), json_extract(audit_json, '$.decided_by'), json_extract(audit_json, '$.audited_at')
  FROM catalogue_cleanup_backup WHERE batch = '2026-12' AND audit_json IS NOT NULL;

-- the activities this clean-up added (ids start with act_bd-) are switched off, not deleted
UPDATE activities SET active = 0, updated_at = unixepoch() WHERE id LIKE 'act_bd-%';

-- the old category list
UPDATE activity_categories SET active = 1 WHERE id IN ('nightlife', 'learning', 'other');
UPDATE activity_categories SET label = 'Food & Drinks' WHERE id = 'food_drinks';
