-- Nightlife, Learning and Other are retired (bars and clubs are not activities; nothing is left in them). They stay valid for old votes and saved filters.
UPDATE activity_categories SET active = 0 WHERE id IN ('nightlife', 'learning', 'other');
UPDATE activity_categories SET label = 'Food & drink experiences' WHERE id = 'food_drinks';
