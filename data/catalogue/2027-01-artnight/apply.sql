-- Hide the "Guided painting night" card (ArtNight), January 2027, on the owner's request: ArtNight offers nothing in Belgium.
-- Writes what the app writes when the owner removes a card (Admin -> Swipe Manager), so it can be put back there. Nothing is deleted.
-- Only acts while the card is visible, marked "keep", and no match or plan uses it. Running it twice changes nothing.

-- 1. a copy of what changes (the way back, see revert.sql)
INSERT OR IGNORE INTO catalogue_cleanup_backup (activity_id, batch, before_json, audit_json)
SELECT a.id, '2027-01-artnight',
  json_object('active', a.active, 'status', a.status, 'updated_at', a.updated_at, 'decision', d.decision, 'prev_active', d.prev_active, 'prev_status', d.prev_status, 'note', d.note, 'decided_at', d.decided_at),
  (SELECT json_object('activity_id', x.activity_id, 'outcome', x.outcome, 'rule', x.rule, 'reason', x.reason, 'confidence', x.confidence, 'issues', x.issues, 'duplicate_of', x.duplicate_of, 'hidden', x.hidden, 'previous_active', x.previous_active, 'previous_status', x.previous_status, 'source', x.source, 'decided_by', x.decided_by, 'audited_at', x.audited_at) FROM activity_audits x WHERE x.activity_id = a.id)
FROM activities a JOIN owner_activity_decisions d ON d.activity_id = a.id
WHERE a.id = 'act_artnight-brussels' AND a.active = 1 AND d.decision = 'keep'
  AND NOT EXISTS (SELECT 1 FROM matches m WHERE m.activity_id = a.id)
  AND NOT EXISTS (SELECT 1 FROM plans p WHERE p.activity_id = a.id);

-- 2. the line in the owner's decision list (what "undo" reads)
INSERT INTO owner_decision_log (activity_id, kind, from_decision, to_decision, version, prev_active, prev_status, prev_dec_active, prev_dec_status, prev_audit, note, decided_by, decided_at)
SELECT a.id, 'decide', d.decision, 'delete', d.version + 1, a.active, a.status, d.prev_active, d.prev_status,
  coalesce((SELECT json_object('activity_id', x.activity_id, 'outcome', x.outcome, 'rule', x.rule, 'reason', x.reason, 'confidence', x.confidence, 'issues', x.issues, 'duplicate_of', x.duplicate_of, 'hidden', x.hidden, 'previous_active', x.previous_active, 'previous_status', x.previous_status, 'source', x.source, 'decided_by', x.decided_by, 'audited_at', x.audited_at) FROM activity_audits x WHERE x.activity_id = a.id), 'null'),
  'ArtNight biedt niets aan in België (2027-01-artnight)', d.decided_by, unixepoch()
FROM activities a JOIN owner_activity_decisions d ON d.activity_id = a.id
WHERE a.id = 'act_artnight-brussels' AND a.active = 1 AND d.decision = 'keep'
  AND NOT EXISTS (SELECT 1 FROM matches m WHERE m.activity_id = a.id)
  AND NOT EXISTS (SELECT 1 FROM plans p WHERE p.activity_id = a.id);

-- 3. the decision: removed
UPDATE owner_activity_decisions
   SET decision = 'delete', version = version + 1, note = 'ArtNight biedt niets aan in België (2027-01-artnight)', decided_at = unixepoch(),
       prev_active = (SELECT a.active FROM activities a WHERE a.id = 'act_artnight-brussels'),
       prev_status = (SELECT a.status FROM activities a WHERE a.id = 'act_artnight-brussels')
 WHERE activity_id = 'act_artnight-brussels' AND decision = 'keep'
   AND EXISTS (SELECT 1 FROM owner_decision_log l WHERE l.activity_id = 'act_artnight-brussels' AND l.version = owner_activity_decisions.version + 1 AND l.to_decision = 'delete' AND l.undone = 0 AND l.note = 'ArtNight biedt niets aan in België (2027-01-artnight)');

-- 4. the reason it is hidden
INSERT INTO activity_audits (activity_id, outcome, rule, reason, confidence, issues, hidden, previous_active, previous_status, source, decided_by, audited_at)
SELECT a.id, 'exclude', 'owner_swipe', 'ArtNight biedt niets aan in België. Verwijderd op vraag van de eigenaar.', 'high', '[]', 1, a.active, a.status, 'owner', d.decided_by, unixepoch()
FROM activities a JOIN owner_activity_decisions d ON d.activity_id = a.id
WHERE a.id = 'act_artnight-brussels' AND a.active = 1 AND d.decision = 'delete' AND d.note = 'ArtNight biedt niets aan in België (2027-01-artnight)'
ON CONFLICT(activity_id) DO UPDATE SET outcome = excluded.outcome, rule = excluded.rule, reason = excluded.reason, confidence = excluded.confidence,
  hidden = 1, previous_active = excluded.previous_active, previous_status = excluded.previous_status, source = excluded.source, decided_by = excluded.decided_by, audited_at = excluded.audited_at;

-- 5. hide the card
UPDATE activities SET active = 0, status = 'inactive', updated_at = unixepoch() WHERE id = 'act_artnight-brussels' AND active = 1 AND EXISTS (SELECT 1 FROM owner_activity_decisions d WHERE d.activity_id = 'act_artnight-brussels' AND d.decision = 'delete' AND d.note = 'ArtNight biedt niets aan in België (2027-01-artnight)');
