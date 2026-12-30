-- ReliefLink — seed data (SYNTHETIC demo data, for demonstration only)
-- Run AFTER schema.sql, and AFTER creating the 4 demo users in
-- Authentication -> Add user (email confirm OFF):
--   admin@relieflink.demo / Admin@1234
--   ngo@relieflink.demo / Ngo@1234
--   community@relieflink.demo / Community@1234
--   donor@relieflink.demo / Donor@1234

-- Profiles (ids are looked up from auth.users by email)
insert into profiles (id, email, name, role, org_name, district)
select id, 'admin@relieflink.demo', 'ReliefLink Admin', 'admin', 'ReliefLink', 'Dhaka'
from auth.users where email = 'admin@relieflink.demo';

insert into profiles (id, email, name, role, org_name, district)
select id, 'ngo@relieflink.demo', 'Feni Relief Foundation', 'ngo', 'Feni Relief Foundation', 'Feni'
from auth.users where email = 'ngo@relieflink.demo';

insert into profiles (id, email, name, role, org_name, district)
select id, 'community@relieflink.demo', 'Rahim Uddin', 'community', null, 'Feni'
from auth.users where email = 'community@relieflink.demo';

insert into profiles (id, email, name, role, org_name, district)
select id, 'donor@relieflink.demo', 'Tanvir Hasan', 'donor', null, 'Dhaka'
from auth.users where email = 'donor@relieflink.demo';

-- Affected areas (approximate public district coordinates)
insert into affected_areas (district, upazila, disaster_type, severity, families_affected, water_level, lat, lng) values
('Feni', 'Sadar', 'flood', 'critical', 12000, '4.2 ft above danger level', 23.0159, 91.3976),
('Noakhali', 'Begumganj', 'flood', 'high', 8000, '2.8 ft above danger level', 22.9556, 91.1050),
('Cumilla', 'Burichang', 'flood', 'high', 6500, '2.1 ft above danger level', 23.5411, 91.1266),
('Sylhet', 'Companiganj', 'flood', 'moderate', 4000, '1.2 ft above danger level', 25.1058, 91.7333),
('Kurigram', 'Sadar', 'flood', 'moderate', 5500, '1.5 ft above danger level', 25.8057, 89.6365),
('Khulna', 'Koyra', 'cyclone', 'high', 7000, null, 22.8103, 89.6295),
('Naogaon', 'Sadar', 'cold_wave', 'high', 6500, null, 24.8136, 88.9318);

-- Needs (posted by the community demo user; areas looked up by district)
insert into needs (area_id, posted_by, category, item, quantity, unit, urgency, status)
select a.id, p.id, 'food', 'Dry food packets', 500, 'packets', 'urgent', 'open'
from affected_areas a, profiles p
where a.district = 'Feni' and p.email = 'community@relieflink.demo';

insert into needs (area_id, posted_by, category, item, quantity, unit, urgency, status)
select a.id, p.id, 'water', 'Clean drinking water', 1000, 'litres', 'urgent', 'open'
from affected_areas a, profiles p
where a.district = 'Feni' and p.email = 'community@relieflink.demo';

insert into needs (area_id, posted_by, category, item, quantity, unit, urgency, status)
select a.id, p.id, 'medicine', 'Medicine kits (ORS, saline)', 200, 'kits', 'high', 'committed'
from affected_areas a, profiles p
where a.district = 'Noakhali' and p.email = 'community@relieflink.demo';

insert into needs (area_id, posted_by, category, item, quantity, unit, urgency, status)
select a.id, p.id, 'shelter', 'Tents / shelter', 50, 'tents', 'high', 'open'
from affected_areas a, profiles p
where a.district = 'Cumilla' and p.email = 'community@relieflink.demo';

insert into needs (area_id, posted_by, category, item, quantity, unit, urgency, status)
select a.id, p.id, 'boat', 'Rescue boats', 5, 'boats', 'urgent', 'in_transit'
from affected_areas a, profiles p
where a.district = 'Sylhet' and p.email = 'community@relieflink.demo';

insert into needs (area_id, posted_by, category, item, quantity, unit, urgency, status)
select a.id, p.id, 'food', 'Baby food', 100, 'packets', 'normal', 'open'
from affected_areas a, profiles p
where a.district = 'Kurigram' and p.email = 'community@relieflink.demo';

insert into needs (area_id, posted_by, category, item, quantity, unit, urgency, status)
select a.id, p.id, 'shelter', 'Roofing tin sheets', 200, 'sheets', 'high', 'open'
from affected_areas a, profiles p
where a.district = 'Khulna' and p.email = 'community@relieflink.demo';

insert into needs (area_id, posted_by, category, item, quantity, unit, urgency, status)
select a.id, p.id, 'water', 'Drinking water', 800, 'litres', 'high', 'open'
from affected_areas a, profiles p
where a.district = 'Khulna' and p.email = 'community@relieflink.demo';

insert into needs (area_id, posted_by, category, item, quantity, unit, urgency, status)
select a.id, p.id, 'food', 'Cooking oil + rice', 300, 'kg', 'high', 'open'
from affected_areas a, profiles p
where a.district = 'Feni' and p.email = 'community@relieflink.demo';

insert into needs (area_id, posted_by, category, item, quantity, unit, urgency, status)
select a.id, p.id, 'water', 'Water purification tablets', 5000, 'tablets', 'high', 'committed'
from affected_areas a, profiles p
where a.district = 'Noakhali' and p.email = 'community@relieflink.demo';

insert into needs (area_id, posted_by, category, item, quantity, unit, urgency, status, verified)
select a.id, p.id, 'clothes', 'Clothes', 300, 'sets', 'normal', 'delivered', true
from affected_areas a, profiles p
where a.district = 'Cumilla' and p.email = 'community@relieflink.demo';

-- Current winter cold wave (Dec 2026): northern districts are in a mild
-- cold wave; the government and NGOs are distributing blankets right now.
insert into needs (area_id, posted_by, category, item, quantity, unit, urgency, status)
select a.id, p.id, 'clothes', 'Blankets', 2000, 'pieces', 'urgent', 'committed'
from affected_areas a, profiles p
where a.district = 'Naogaon' and p.email = 'community@relieflink.demo';

insert into needs (area_id, posted_by, category, item, quantity, unit, urgency, status)
select a.id, p.id, 'clothes', 'Warm clothes for children', 500, 'sets', 'high', 'open'
from affected_areas a, profiles p
where a.district = 'Naogaon' and p.email = 'community@relieflink.demo';

-- Offers
insert into offers (need_id, offered_by, org_name, quantity, note, status)
select n.id, p.id, 'Feni Relief Foundation', 200, 'Medicine kits ready in Dhaka, departing tomorrow morning.', 'committed'
from needs n, profiles p
where n.item = 'Medicine kits (ORS, saline)' and p.email = 'ngo@relieflink.demo';

insert into offers (need_id, offered_by, org_name, quantity, note, status)
select n.id, p.id, 'Sylhet Volunteer Group', 5, 'Boats on the way from Sylhet town.', 'in_transit'
from needs n, profiles p
where n.item = 'Rescue boats' and p.email = 'donor@relieflink.demo';

insert into offers (need_id, offered_by, org_name, quantity, note, status)
select n.id, p.id, 'Feni Relief Foundation', 5000, 'Tablets packed, truck loading now.', 'committed'
from needs n, profiles p
where n.item = 'Water purification tablets' and p.email = 'ngo@relieflink.demo';

insert into offers (need_id, offered_by, org_name, quantity, note, status)
select n.id, p.id, 'Cumilla Relief Collective', 300, 'Delivered to Burichang shelter centre.', 'delivered'
from needs n, profiles p
where n.item = 'Clothes' and p.email = 'donor@relieflink.demo';

insert into offers (need_id, offered_by, org_name, quantity, note, status)
select n.id, p.id, 'North Winter Relief Collective', 500, 'Blankets collected in Dhaka, truck leaving tonight.', 'committed'
from needs n, profiles p
where n.item = 'Blankets' and p.email = 'ngo@relieflink.demo';
