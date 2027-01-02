-- Put the ArtNight card back exactly as it was (only while it is still hidden by apply.sql).
-- (Admin -> Swipe Manager -> undo does the same.)

-- 1. card visible again
UPDATE activities SET (active, status, updated_at) =
  (SELECT json_extract(b.before_json, '$.active'), json_extract(b.before_json, '$.status'), json_extract(b.before_json, '$.updated_at') FROM catalogue_cleanup_backup b WHERE b.activity_id = 'act_artnight-brussels' AND b.batch = '2027-01-artnight')
WHERE id = 'act_artnight-brussels' AND EXISTS (SELECT 1 FROM owner_activity_decisions d WHERE d.activity_id = 'act_artnight-brussels' AND d.decision = 'delete' AND d.note = 'ArtNight biedt niets aan in België (2027-01-artnight)');

-- 2. the audit row as it was
INSERT INTO activity_audits (activity_id, outcome, rule, reason, confidence, issues, duplicate_of, hidden, previous_active, previous_status, source, decided_by, audited_at)
SELECT json_extract(b.audit_json, '$.activity_id'), json_extract(b.audit_json, '$.outcome'), json_extract(b.audit_json, '$.rule'), json_extract(b.audit_json, '$.reason'), json_extract(b.audit_json, '$.confidence'), json_extract(b.audit_json, '$.issues'), json_extract(b.audit_json, '$.duplicate_of'), json_extract(b.audit_json, '$.hidden'), json_extract(b.audit_json, '$.previous_active'), json_extract(b.audit_json, '$.previous_status'), json_extract(b.audit_json, '$.source'), json_extract(b.audit_json, '$.decided_by'), json_extract(b.audit_json, '$.audited_at')
FROM catalogue_cleanup_backup b
WHERE b.activity_id = 'act_artnight-brussels' AND b.batch = '2027-01-artnight' AND b.audit_json IS NOT NULL AND EXISTS (SELECT 1 FROM owner_activity_decisions d WHERE d.activity_id = 'act_artnight-brussels' AND d.decision = 'delete' AND d.note = 'ArtNight biedt niets aan in België (2027-01-artnight)')
ON CONFLICT(activity_id) DO UPDATE SET outcome = excluded.outcome, rule = excluded.rule, reason = excluded.reason, confidence = excluded.confidence, issues = excluded.issues, duplicate_of = excluded.duplicate_of, hidden = excluded.hidden, previous_active = excluded.previous_active, previous_status = excluded.previous_status, source = excluded.source, decided_by = excluded.decided_by, audited_at = excluded.audited_at;

DELETE FROM activity_audits WHERE activity_id = 'act_artnight-brussels' AND rule = 'owner_swipe'
  AND EXISTS (SELECT 1 FROM catalogue_cleanup_backup b WHERE b.activity_id = 'act_artnight-brussels' AND b.batch = '2027-01-artnight' AND b.audit_json IS NULL)
  AND EXISTS (SELECT 1 FROM owner_activity_decisions d WHERE d.activity_id = 'act_artnight-brussels' AND d.decision = 'delete' AND d.note = 'ArtNight biedt niets aan in België (2027-01-artnight)');

-- 3. the log line no longer counts
UPDATE owner_decision_log SET undone = 1 WHERE activity_id = 'act_artnight-brussels' AND note = 'ArtNight biedt niets aan in België (2027-01-artnight)' AND undone = 0 AND EXISTS (SELECT 1 FROM owner_activity_decisions d WHERE d.activity_id = 'act_artnight-brussels' AND d.decision = 'delete' AND d.note = 'ArtNight biedt niets aan in België (2027-01-artnight)');

-- 4. the decision as it was (the version goes up, so an admin screen that is still open cannot overwrite it)
UPDATE owner_activity_decisions SET (decision, version, prev_active, prev_status, note, decided_at) =
  (SELECT json_extract(b.before_json, '$.decision'), owner_activity_decisions.version + 1, json_extract(b.before_json, '$.prev_active'), json_extract(b.before_json, '$.prev_status'), json_extract(b.before_json, '$.note'), json_extract(b.before_json, '$.decided_at')
     FROM catalogue_cleanup_backup b WHERE b.activity_id = 'act_artnight-brussels' AND b.batch = '2027-01-artnight')
WHERE activity_id = 'act_artnight-brussels' AND decision = 'delete' AND note = 'ArtNight biedt niets aan in België (2027-01-artnight)';
