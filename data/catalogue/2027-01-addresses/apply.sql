-- Real street address and map position for 24 hand-written cards (January 2027). Nothing is deleted or hidden; revert.sql puts everything back.
-- A card that got an address in the meantime is left alone (every statement asks for an empty address).

-- 1. a copy of what changes (the way back)
INSERT OR IGNORE INTO catalogue_cleanup_backup (activity_id, batch, before_json, audit_json)
SELECT a.id, '2027-01-addresses', json_object('address', a.address, 'lat', a.lat, 'lng', a.lng, 'updated_at', a.updated_at), NULL
FROM activities a WHERE a.id IN ('act_3-fonteinen-beersel', 'act_africamuseum-tervuren', 'act_autoworld-brussels', 'act_be-mine-beringen', 'act_bellewaerde-ieper', 'act_de-mosten-meer', 'act_de-nekker-mechelen', 'act_euro-space-center-transinne', 'act_grotte-de-han', 'act_grottes-de-neptune-couvin', 'act_grottes-de-remouchamps', 'act_guy-delforge-perfume-namur', 'act_in-flanders-fields-ieper', 'act_magritte-museum-brussels', 'act_mangata-adventure-tongeren', 'act_mim-brussels', 'act_mmmmh-cooking-workshop', 'act_natural-sciences-museum-brussels', 'act_nemo33-brussels', 'act_or-coffee-cupping-ghent', 'act_red-star-line-museum-antwerp', 'act_technopolis-mechelen', 'act_walibi-belgium-wavre', 'act_wijndomein-aldeneyck-aldeneik-maaseik') AND coalesce(a.address, '') = '';

-- 2. address and position (lat/lng are millionths of a degree)
UPDATE activities SET address = 'Molenstraat 47, 1651 Lot', lat = 50763234, lng = 4273414, updated_at = unixepoch() WHERE id = 'act_3-fonteinen-beersel' AND coalesce(address, '') = '';
UPDATE activities SET address = 'Leuvensesteenweg 13, 3080 Tervuren', lat = 50829380, lng = 4517780, updated_at = unixepoch() WHERE id = 'act_africamuseum-tervuren' AND coalesce(address, '') = '';
UPDATE activities SET address = 'Parc du Cinquantenaire 11, 1000 Bruxelles', lat = 50839457, lng = 4393554, updated_at = unixepoch() WHERE id = 'act_autoworld-brussels' AND coalesce(address, '') = '';
UPDATE activities SET address = 'Koolmijnlaan 203, 3582 Beringen', lat = 51070997, lng = 5221705, updated_at = unixepoch() WHERE id = 'act_be-mine-beringen' AND coalesce(address, '') = '';
UPDATE activities SET address = 'Meenseweg 497, 8902 Ieper', lat = 50847470, lng = 2950091, updated_at = unixepoch() WHERE id = 'act_bellewaerde-ieper' AND coalesce(address, '') = '';
UPDATE activities SET address = 'Hoogeind 74b, 2321 Meer', lat = 51470910, lng = 4740602, updated_at = unixepoch() WHERE id = 'act_de-mosten-meer' AND coalesce(address, '') = '';
UPDATE activities SET address = 'Nekkerspoel-Borcht 19, 2800 Mechelen', lat = 51025217, lng = 4504148, updated_at = unixepoch() WHERE id = 'act_de-nekker-mechelen' AND coalesce(address, '') = '';
UPDATE activities SET address = 'Rue Devant les Hêtres 1, 6890 Transinne', lat = 50007701, lng = 5220361, updated_at = unixepoch() WHERE id = 'act_euro-space-center-transinne' AND coalesce(address, '') = '';
UPDATE activities SET address = 'Rue Joseph Lamotte 2, 5580 Han-sur-Lesse', lat = 50125373, lng = 5187417, updated_at = unixepoch() WHERE id = 'act_grotte-de-han' AND coalesce(address, '') = '';
UPDATE activities SET address = 'Rue de l''Adujoir 24, 5660 Petigny', lat = 50065894, lng = 4513305, updated_at = unixepoch() WHERE id = 'act_grottes-de-neptune-couvin' AND coalesce(address, '') = '';
UPDATE activities SET address = 'Rue de Louveigné 3, 4920 Aywaille', lat = 50480063, lng = 5712314, updated_at = unixepoch() WHERE id = 'act_grottes-de-remouchamps' AND coalesce(address, '') = '';
UPDATE activities SET address = 'Route Merveilleuse 60, 5000 Namur', lat = 50459914, lng = 4863701, updated_at = unixepoch() WHERE id = 'act_guy-delforge-perfume-namur' AND coalesce(address, '') = '';
UPDATE activities SET address = 'Grote Markt 34, 8900 Ieper', lat = 50851035, lng = 2885401, updated_at = unixepoch() WHERE id = 'act_in-flanders-fields-ieper' AND coalesce(address, '') = '';
UPDATE activities SET address = 'Place Royale 2, 1000 Bruxelles', lat = 50842401, lng = 4358772, updated_at = unixepoch() WHERE id = 'act_magritte-museum-brussels' AND coalesce(address, '') = '';
UPDATE activities SET address = 'Blaarstraat 99, 3700 Tongeren', lat = 50782568, lng = 5481767, updated_at = unixepoch() WHERE id = 'act_mangata-adventure-tongeren' AND coalesce(address, '') = '';
UPDATE activities SET address = 'Rue Montagne de la Cour 2, 1000 Bruxelles', lat = 50842836, lng = 4359096, updated_at = unixepoch() WHERE id = 'act_mim-brussels' AND coalesce(address, '') = '';
UPDATE activities SET address = 'Boulevard de la Woluwe 70, 1200 Woluwe-Saint-Lambert', lat = 50845430, lng = 4437678, updated_at = unixepoch() WHERE id = 'act_mmmmh-cooking-workshop' AND coalesce(address, '') = '';
UPDATE activities SET address = 'Rue Vautier 29, 1000 Bruxelles', lat = 50836509, lng = 4376494, updated_at = unixepoch() WHERE id = 'act_natural-sciences-museum-brussels' AND coalesce(address, '') = '';
UPDATE activities SET address = 'Rue de Stalle 333, 1180 Uccle', lat = 50796079, lng = 4316926, updated_at = unixepoch() WHERE id = 'act_nemo33-brussels' AND coalesce(address, '') = '';
UPDATE activities SET address = 'Sint-Pietersnieuwstraat 126A, 9000 Gent', lat = 51047226, lng = 3726918, updated_at = unixepoch() WHERE id = 'act_or-coffee-cupping-ghent' AND coalesce(address, '') = '';
UPDATE activities SET address = 'Montevideostraat 3, 2000 Antwerpen', lat = 51233332, lng = 4403412, updated_at = unixepoch() WHERE id = 'act_red-star-line-museum-antwerp' AND coalesce(address, '') = '';
UPDATE activities SET address = 'Technologielaan 1, 2800 Mechelen', lat = 51001909, lng = 4470210, updated_at = unixepoch() WHERE id = 'act_technopolis-mechelen' AND coalesce(address, '') = '';
UPDATE activities SET address = 'Boulevard de l''Europe 100, 1300 Wavre', lat = 50698806, lng = 4589919, updated_at = unixepoch() WHERE id = 'act_walibi-belgium-wavre' AND coalesce(address, '') = '';
UPDATE activities SET address = 'Hamontweg 81, 3680 Maaseik', lat = 51103336, lng = 5802707, updated_at = unixepoch() WHERE id = 'act_wijndomein-aldeneyck-aldeneik-maaseik' AND coalesce(address, '') = '';
