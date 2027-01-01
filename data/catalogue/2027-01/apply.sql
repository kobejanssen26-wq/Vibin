-- One card per park, and Plopsaland De Panne back (January 2027). Nothing is deleted; revert.sql puts everything back.

-- 1. a copy of every row that changes, and its audit row (the way back)
INSERT OR IGNORE INTO catalogue_cleanup_backup (activity_id, batch, before_json, audit_json)
SELECT a.id, '2027-01-parks',
  json_object('active', a.active, 'status', a.status, 'city', a.city, 'location_label', a.location_label, 'address', a.address, 'lat', a.lat, 'lng', a.lng, 'website_url', a.website_url, 'provider_website', a.provider_website, 'description', a.description, 'short_description', a.short_description, 'description_source', a.description_source, 'description_checked_at', a.description_checked_at, 'opening_hours', a.opening_hours, 'category_id', a.category_id, 'subcategory', a.subcategory, 'image_url', a.image_url, 'image_source', a.image_source, 'image_attribution', a.image_attribution, 'image_is_generic', a.image_is_generic, 'web_status', a.web_status, 'web_checked_at', a.web_checked_at, 'updated_at', a.updated_at),
  (SELECT json_object('outcome', x.outcome, 'rule', x.rule, 'reason', x.reason, 'confidence', x.confidence, 'issues', x.issues, 'duplicate_of', x.duplicate_of, 'hidden', x.hidden, 'previous_active', x.previous_active, 'previous_status', x.previous_status, 'source', x.source, 'decided_by', x.decided_by, 'audited_at', x.audited_at) FROM activity_audits x WHERE x.activity_id = a.id)
FROM activities a WHERE a.id IN ('act_bobbejaanland-lichtaart', 'act_mini-europe-brussels', 'act_osm-escape-n5793429953', 'act_osm-themepark-w208501459', 'act_osm-themepark-w28059049', 'act_osm-themepark-w71333941', 'act_osm-waterpark-w406998109', 'act_osm-zoo-r6126643', 'act_osm-zoo-w251508700', 'act_osm-zoo-w5088713', 'act_pairi-daiza-brugelette', 'act_planckendael-mechelen');

-- 2. the cards that stay get the right place
UPDATE activities SET city = 'Lichtaart', location_label = 'Bobbejaanland, Lichtaart', address = 'Olensteenweg 45, 2460 Lichtaart', lat = 51201156, lng = 4908291, updated_at = unixepoch() WHERE id = 'act_bobbejaanland-lichtaart';
UPDATE activities SET address = 'Domaine de Cambron, 7940 Brugelette', lat = 50584806, lng = 3886873, updated_at = unixepoch() WHERE id = 'act_pairi-daiza-brugelette';
UPDATE activities SET address = 'Leuvensesteenweg 582, 2812 Mechelen', lat = 50999946, lng = 4516436, website_url = 'https://www.zooplanckendael.be', provider_website = 'https://www.zooplanckendael.be', description = 'A spacious walk-through zoo near Mechelen with large enclosures grouped by continent and a big adventure playground. A full afternoon or day.', updated_at = unixepoch() WHERE id = 'act_planckendael-mechelen';
UPDATE activities SET address = 'Avenue du Football 1, 1020 Laeken', lat = 50894153, lng = 4338668, opening_hours = '{"Mon":"09:30-18:00","Tue":"09:30-18:00","Wed":"09:30-18:00","Thu":"09:30-18:00","Fri":"09:30-18:00","Sat":"09:30-18:00","Sun":"09:30-18:00"}', updated_at = unixepoch() WHERE id = 'act_mini-europe-brussels';

-- 3. hide the second copy: only while the other card is visible and no match, plan or deal uses this one
INSERT INTO activity_audits (activity_id, outcome, rule, reason, confidence, issues, duplicate_of, hidden, previous_active, previous_status, source, decided_by, audited_at)
SELECT a.id, 'duplicate', 'duplicate_of_better', 'Dubbele vermelding van "Bobbejaanland" (act_bobbejaanland-lichtaart).', 'high', '[]', 'act_bobbejaanland-lichtaart', 1, a.active, a.status, 'owner', NULL, unixepoch()
FROM activities a WHERE a.id = 'act_osm-themepark-w28059049' AND a.active = 1
  AND NOT EXISTS (SELECT 1 FROM matches m WHERE m.activity_id = a.id)
  AND NOT EXISTS (SELECT 1 FROM plans p WHERE p.activity_id = a.id)
  AND NOT EXISTS (SELECT 1 FROM deals d WHERE d.activity_id = a.id)
  AND EXISTS (SELECT 1 FROM activities k WHERE k.id = 'act_bobbejaanland-lichtaart' AND k.active = 1 AND k.image_is_generic = 0 AND coalesce(k.image_url, '') <> '')
ON CONFLICT(activity_id) DO UPDATE SET outcome = excluded.outcome, rule = excluded.rule, reason = excluded.reason, confidence = excluded.confidence, issues = excluded.issues, duplicate_of = excluded.duplicate_of, hidden = excluded.hidden, previous_active = excluded.previous_active, previous_status = excluded.previous_status, source = excluded.source, decided_by = excluded.decided_by, audited_at = excluded.audited_at;
UPDATE activities SET active = 0, status = 'inactive', updated_at = unixepoch() WHERE id = 'act_osm-themepark-w28059049'
  AND EXISTS (SELECT 1 FROM activity_audits u WHERE u.activity_id = activities.id AND u.duplicate_of = 'act_bobbejaanland-lichtaart' AND u.hidden = 1);
INSERT INTO activity_audits (activity_id, outcome, rule, reason, confidence, issues, duplicate_of, hidden, previous_active, previous_status, source, decided_by, audited_at)
SELECT a.id, 'duplicate', 'duplicate_of_better', 'Dubbele vermelding van "Pairi Daiza" (act_pairi-daiza-brugelette).', 'high', '[]', 'act_pairi-daiza-brugelette', 1, a.active, a.status, 'owner', NULL, unixepoch()
FROM activities a WHERE a.id = 'act_osm-zoo-w251508700' AND a.active = 1
  AND NOT EXISTS (SELECT 1 FROM matches m WHERE m.activity_id = a.id)
  AND NOT EXISTS (SELECT 1 FROM plans p WHERE p.activity_id = a.id)
  AND NOT EXISTS (SELECT 1 FROM deals d WHERE d.activity_id = a.id)
  AND EXISTS (SELECT 1 FROM activities k WHERE k.id = 'act_pairi-daiza-brugelette' AND k.active = 1 AND k.image_is_generic = 0 AND coalesce(k.image_url, '') <> '')
ON CONFLICT(activity_id) DO UPDATE SET outcome = excluded.outcome, rule = excluded.rule, reason = excluded.reason, confidence = excluded.confidence, issues = excluded.issues, duplicate_of = excluded.duplicate_of, hidden = excluded.hidden, previous_active = excluded.previous_active, previous_status = excluded.previous_status, source = excluded.source, decided_by = excluded.decided_by, audited_at = excluded.audited_at;
UPDATE activities SET active = 0, status = 'inactive', updated_at = unixepoch() WHERE id = 'act_osm-zoo-w251508700'
  AND EXISTS (SELECT 1 FROM activity_audits u WHERE u.activity_id = activities.id AND u.duplicate_of = 'act_pairi-daiza-brugelette' AND u.hidden = 1);
INSERT INTO activity_audits (activity_id, outcome, rule, reason, confidence, issues, duplicate_of, hidden, previous_active, previous_status, source, decided_by, audited_at)
SELECT a.id, 'duplicate', 'duplicate_of_better', 'Dubbele vermelding van "ZOO Planckendael" (act_planckendael-mechelen).', 'high', '[]', 'act_planckendael-mechelen', 1, a.active, a.status, 'owner', NULL, unixepoch()
FROM activities a WHERE a.id = 'act_osm-zoo-r6126643' AND a.active = 1
  AND NOT EXISTS (SELECT 1 FROM matches m WHERE m.activity_id = a.id)
  AND NOT EXISTS (SELECT 1 FROM plans p WHERE p.activity_id = a.id)
  AND NOT EXISTS (SELECT 1 FROM deals d WHERE d.activity_id = a.id)
  AND EXISTS (SELECT 1 FROM activities k WHERE k.id = 'act_planckendael-mechelen' AND k.active = 1 AND k.image_is_generic = 0 AND coalesce(k.image_url, '') <> '')
ON CONFLICT(activity_id) DO UPDATE SET outcome = excluded.outcome, rule = excluded.rule, reason = excluded.reason, confidence = excluded.confidence, issues = excluded.issues, duplicate_of = excluded.duplicate_of, hidden = excluded.hidden, previous_active = excluded.previous_active, previous_status = excluded.previous_status, source = excluded.source, decided_by = excluded.decided_by, audited_at = excluded.audited_at;
UPDATE activities SET active = 0, status = 'inactive', updated_at = unixepoch() WHERE id = 'act_osm-zoo-r6126643'
  AND EXISTS (SELECT 1 FROM activity_audits u WHERE u.activity_id = activities.id AND u.duplicate_of = 'act_planckendael-mechelen' AND u.hidden = 1);
INSERT INTO activity_audits (activity_id, outcome, rule, reason, confidence, issues, duplicate_of, hidden, previous_active, previous_status, source, decided_by, audited_at)
SELECT a.id, 'duplicate', 'duplicate_of_better', 'Dubbele vermelding van "ZOO Antwerp" (act_zoo-antwerpen).', 'high', '[]', 'act_zoo-antwerpen', 1, a.active, a.status, 'owner', NULL, unixepoch()
FROM activities a WHERE a.id = 'act_osm-zoo-w5088713' AND a.active = 1
  AND NOT EXISTS (SELECT 1 FROM matches m WHERE m.activity_id = a.id)
  AND NOT EXISTS (SELECT 1 FROM plans p WHERE p.activity_id = a.id)
  AND NOT EXISTS (SELECT 1 FROM deals d WHERE d.activity_id = a.id)
  AND EXISTS (SELECT 1 FROM activities k WHERE k.id = 'act_zoo-antwerpen' AND k.active = 1 AND k.image_is_generic = 0 AND coalesce(k.image_url, '') <> '')
ON CONFLICT(activity_id) DO UPDATE SET outcome = excluded.outcome, rule = excluded.rule, reason = excluded.reason, confidence = excluded.confidence, issues = excluded.issues, duplicate_of = excluded.duplicate_of, hidden = excluded.hidden, previous_active = excluded.previous_active, previous_status = excluded.previous_status, source = excluded.source, decided_by = excluded.decided_by, audited_at = excluded.audited_at;
UPDATE activities SET active = 0, status = 'inactive', updated_at = unixepoch() WHERE id = 'act_osm-zoo-w5088713'
  AND EXISTS (SELECT 1 FROM activity_audits u WHERE u.activity_id = activities.id AND u.duplicate_of = 'act_zoo-antwerpen' AND u.hidden = 1);
INSERT INTO activity_audits (activity_id, outcome, rule, reason, confidence, issues, duplicate_of, hidden, previous_active, previous_status, source, decided_by, audited_at)
SELECT a.id, 'duplicate', 'duplicate_of_better', 'Dubbele vermelding van "Mini-Europe" (act_mini-europe-brussels).', 'high', '[]', 'act_mini-europe-brussels', 1, a.active, a.status, 'owner', NULL, unixepoch()
FROM activities a WHERE a.id = 'act_osm-themepark-w208501459' AND a.active = 1
  AND NOT EXISTS (SELECT 1 FROM matches m WHERE m.activity_id = a.id)
  AND NOT EXISTS (SELECT 1 FROM plans p WHERE p.activity_id = a.id)
  AND NOT EXISTS (SELECT 1 FROM deals d WHERE d.activity_id = a.id)
  AND EXISTS (SELECT 1 FROM activities k WHERE k.id = 'act_mini-europe-brussels' AND k.active = 1 AND k.image_is_generic = 0 AND coalesce(k.image_url, '') <> '')
ON CONFLICT(activity_id) DO UPDATE SET outcome = excluded.outcome, rule = excluded.rule, reason = excluded.reason, confidence = excluded.confidence, issues = excluded.issues, duplicate_of = excluded.duplicate_of, hidden = excluded.hidden, previous_active = excluded.previous_active, previous_status = excluded.previous_status, source = excluded.source, decided_by = excluded.decided_by, audited_at = excluded.audited_at;
UPDATE activities SET active = 0, status = 'inactive', updated_at = unixepoch() WHERE id = 'act_osm-themepark-w208501459'
  AND EXISTS (SELECT 1 FROM activity_audits u WHERE u.activity_id = activities.id AND u.duplicate_of = 'act_mini-europe-brussels' AND u.hidden = 1);
INSERT INTO activity_audits (activity_id, outcome, rule, reason, confidence, issues, duplicate_of, hidden, previous_active, previous_status, source, decided_by, audited_at)
SELECT a.id, 'duplicate', 'duplicate_of_better', 'Dubbele vermelding van "Exit Games Antwerpen" (act_exit-games-antwerpen-antwerpen).', 'high', '[]', 'act_exit-games-antwerpen-antwerpen', 1, a.active, a.status, 'owner', NULL, unixepoch()
FROM activities a WHERE a.id = 'act_osm-escape-n5793429953' AND a.active = 1
  AND NOT EXISTS (SELECT 1 FROM matches m WHERE m.activity_id = a.id)
  AND NOT EXISTS (SELECT 1 FROM plans p WHERE p.activity_id = a.id)
  AND NOT EXISTS (SELECT 1 FROM deals d WHERE d.activity_id = a.id)
  AND EXISTS (SELECT 1 FROM activities k WHERE k.id = 'act_exit-games-antwerpen-antwerpen' AND k.active = 1 AND k.image_is_generic = 0 AND coalesce(k.image_url, '') <> '')
ON CONFLICT(activity_id) DO UPDATE SET outcome = excluded.outcome, rule = excluded.rule, reason = excluded.reason, confidence = excluded.confidence, issues = excluded.issues, duplicate_of = excluded.duplicate_of, hidden = excluded.hidden, previous_active = excluded.previous_active, previous_status = excluded.previous_status, source = excluded.source, decided_by = excluded.decided_by, audited_at = excluded.audited_at;
UPDATE activities SET active = 0, status = 'inactive', updated_at = unixepoch() WHERE id = 'act_osm-escape-n5793429953'
  AND EXISTS (SELECT 1 FROM activity_audits u WHERE u.activity_id = activities.id AND u.duplicate_of = 'act_exit-games-antwerpen-antwerpen' AND u.hidden = 1);

-- 4. switch the two Plopsa parks in De Panne on: own website, a photo from that website, a real description
UPDATE activities SET city = 'De Panne', location_label = 'Plopsaland Belgium, De Panne', address = 'De Pannelaan 68, 8660 De Panne', category_id = 'entertainment', subcategory = 'Theme parks', website_url = 'https://www.plopsa.com/nl/plopsaland-belgium', provider_website = 'https://www.plopsa.com/nl/plopsaland-belgium', image_url = 'https://www.plopsa.com/sites/default/files/styles/io_1200/public/images/2025-02/PDP_HeidiTheRide_Teaser.jpg.webp?itok=2-eZpUfb', short_description = 'Theme park in De Panne with roller coasters such as The Ride to Happiness and Heidi The Ride, water rides, shows and attractions for young children around the Studio 100 characters.', description = 'Theme park in De Panne with roller coasters such as The Ride to Happiness and Heidi The Ride, water rides, shows and attractions for young children around the Studio 100 characters.', description_source = 'website summary 2027-01 (manual, source-validated)', image_source = 'Official website (plopsa.com)', image_attribution = NULL, image_is_generic = 0, web_status = 'alive', active = 1, description_checked_at = unixepoch(), web_checked_at = unixepoch(), updated_at = unixepoch() WHERE id = 'act_osm-themepark-w71333941';
INSERT INTO activity_audits (activity_id, outcome, rule, reason, confidence, issues, duplicate_of, hidden, previous_active, previous_status, source, decided_by, audited_at)
SELECT a.id, 'approved', 'owner', 'Door de eigenaar weer aangezet met eigen website en foto.', 'high', '[]', NULL, 0, NULL, NULL, 'owner', NULL, unixepoch()
FROM activities a WHERE a.id = 'act_osm-themepark-w71333941'
ON CONFLICT(activity_id) DO UPDATE SET outcome = excluded.outcome, rule = excluded.rule, reason = excluded.reason, confidence = excluded.confidence, issues = excluded.issues, duplicate_of = excluded.duplicate_of, hidden = excluded.hidden, previous_active = excluded.previous_active, previous_status = excluded.previous_status, source = excluded.source, decided_by = excluded.decided_by, audited_at = excluded.audited_at;
UPDATE activities SET category_id = 'sport', subcategory = 'Swimming & water parks', website_url = 'https://www.plopsa.com/nl/plopsaqua-de-panne', provider_website = 'https://www.plopsa.com/nl/plopsaqua-de-panne', image_url = 'https://www.plopsa.com/sites/default/files/styles/io_1200/public/images/2025-08/PAQ_DiscoSlide_Teaser.jpg.webp?itok=Yexwpgg3', short_description = 'Water park in De Panne next to Plopsaland, with water slides such as the Disco Slide, a wave pool with storm effects and a heated outdoor pool.', description = 'Water park in De Panne next to Plopsaland, with water slides such as the Disco Slide, a wave pool with storm effects and a heated outdoor pool.', description_source = 'website summary 2027-01 (manual, source-validated)', image_source = 'Official website (plopsa.com)', image_attribution = NULL, image_is_generic = 0, web_status = 'alive', active = 1, description_checked_at = unixepoch(), web_checked_at = unixepoch(), updated_at = unixepoch() WHERE id = 'act_osm-waterpark-w406998109';
INSERT INTO activity_audits (activity_id, outcome, rule, reason, confidence, issues, duplicate_of, hidden, previous_active, previous_status, source, decided_by, audited_at)
SELECT a.id, 'approved', 'owner', 'Door de eigenaar weer aangezet met eigen website en foto.', 'high', '[]', NULL, 0, NULL, NULL, 'owner', NULL, unixepoch()
FROM activities a WHERE a.id = 'act_osm-waterpark-w406998109'
ON CONFLICT(activity_id) DO UPDATE SET outcome = excluded.outcome, rule = excluded.rule, reason = excluded.reason, confidence = excluded.confidence, issues = excluded.issues, duplicate_of = excluded.duplicate_of, hidden = excluded.hidden, previous_active = excluded.previous_active, previous_status = excluded.previous_status, source = excluded.source, decided_by = excluded.decided_by, audited_at = excluded.audited_at;
