-- 02 Reference data and service accounts. Sample values for the hackathon: plan prices and limits are
-- illustrative configuration, not commercial pricing.

-- Service accounts (ACT-12 scheduler, ACT-13 integrations). Id 1 is the system account used by seeds.
INSERT INTO user_account (id, display_name, account_status_id, registration_channel_id, preferred_language_id, is_service_account)
OVERRIDING SYSTEM VALUE
VALUES (1, 'System', lookup_id('account_status', 'active'), lookup_id('registration_channel', 'admin_created'), (SELECT id FROM language WHERE code = 'en'), true),
       (2, 'Scheduler', lookup_id('account_status', 'active'), lookup_id('registration_channel', 'admin_created'), (SELECT id FROM language WHERE code = 'en'), true),
       (3, 'Integration gateway', lookup_id('account_status', 'active'), lookup_id('registration_channel', 'admin_created'), (SELECT id FROM language WHERE code = 'en'), true);
SELECT setval(pg_get_serial_sequence('user_account', 'id'), 100);

INSERT INTO currency (code, label_key_id, minor_unit, symbol)
SELECT v.code, seed_text_key('currency.' || lower(v.code), v.name), v.minor, v.sym
FROM (VALUES ('INR', 'Indian rupee', 2, '₹'), ('USD', 'US dollar', 2, '$'), ('EUR', 'Euro', 2, '€'), ('GBP', 'Pound sterling', 2, '£'),
             ('AED', 'UAE dirham', 2, 'د.إ'), ('SGD', 'Singapore dollar', 2, 'S$')) AS v(code, name, minor, sym);

INSERT INTO country (iso2, iso3, label_key_id, phone_code, currency_id)
SELECT v.iso2, v.iso3, seed_text_key('country.' || lower(v.iso2), v.name), v.phone, (SELECT id FROM currency WHERE code = v.cur)
FROM (VALUES ('IN', 'IND', 'India', '91', 'INR'), ('US', 'USA', 'United States', '1', 'USD'), ('GB', 'GBR', 'United Kingdom', '44', 'GBP'),
             ('AE', 'ARE', 'United Arab Emirates', '971', 'AED'), ('SG', 'SGP', 'Singapore', '65', 'SGD')) AS v(iso2, iso3, name, phone, cur);
SELECT seed_translation('country.in', 'hi', 'भारत'), seed_translation('country.in', 'ta', 'இந்தியா');

INSERT INTO state_region (country_id, code, label_key_id)
SELECT (SELECT id FROM country WHERE iso2 = 'IN'), v.code, seed_text_key('state.in.' || lower(v.code), v.name)
FROM (VALUES ('TN', 'Tamil Nadu'), ('KA', 'Karnataka'), ('MH', 'Maharashtra'), ('DL', 'Delhi'), ('TG', 'Telangana'), ('KL', 'Kerala'),
             ('WB', 'West Bengal'), ('GJ', 'Gujarat'), ('UP', 'Uttar Pradesh'), ('RJ', 'Rajasthan'), ('AP', 'Andhra Pradesh'),
             ('HR', 'Haryana'), ('PB', 'Punjab'), ('MP', 'Madhya Pradesh'), ('OD', 'Odisha')) AS v(code, name);

-- Coordinates are left NULL in the sample: no verified source was used (see city.coordinate_source_id).
INSERT INTO city (state_region_id, label_key_id, search_name)
SELECT (SELECT id FROM state_region WHERE code = v.st), seed_text_key('city.' || v.slug, v.name), lower(v.name)
FROM (VALUES
  ('TN', 'chennai', 'Chennai'), ('TN', 'coimbatore', 'Coimbatore'), ('TN', 'madurai', 'Madurai'), ('TN', 'tiruchirappalli', 'Tiruchirappalli'),
  ('TN', 'salem', 'Salem'), ('TN', 'tirunelveli', 'Tirunelveli'), ('TN', 'hosur', 'Hosur'), ('TN', 'vellore', 'Vellore'),
  ('KA', 'bengaluru', 'Bengaluru'), ('KA', 'mysuru', 'Mysuru'), ('KA', 'mangaluru', 'Mangaluru'), ('KA', 'hubballi', 'Hubballi'),
  ('MH', 'mumbai', 'Mumbai'), ('MH', 'pune', 'Pune'), ('MH', 'nagpur', 'Nagpur'), ('MH', 'nashik', 'Nashik'),
  ('DL', 'new_delhi', 'New Delhi'), ('TG', 'hyderabad', 'Hyderabad'), ('TG', 'warangal', 'Warangal'),
  ('KL', 'kochi', 'Kochi'), ('KL', 'thiruvananthapuram', 'Thiruvananthapuram'), ('KL', 'kozhikode', 'Kozhikode'),
  ('WB', 'kolkata', 'Kolkata'), ('GJ', 'ahmedabad', 'Ahmedabad'), ('GJ', 'surat', 'Surat'), ('GJ', 'vadodara', 'Vadodara'),
  ('UP', 'lucknow', 'Lucknow'), ('UP', 'noida', 'Noida'), ('UP', 'kanpur', 'Kanpur'), ('RJ', 'jaipur', 'Jaipur'),
  ('AP', 'visakhapatnam', 'Visakhapatnam'), ('AP', 'vijayawada', 'Vijayawada'), ('HR', 'gurugram', 'Gurugram'),
  ('PB', 'ludhiana', 'Ludhiana'), ('MP', 'indore', 'Indore'), ('MP', 'bhopal', 'Bhopal'), ('OD', 'bhubaneswar', 'Bhubaneswar')
) AS v(st, slug, name);
SELECT seed_translation('city.chennai', 'ta', 'சென்னை'), seed_translation('city.coimbatore', 'ta', 'கோயம்புத்தூர்'),
       seed_translation('city.madurai', 'ta', 'மதுரை'), seed_translation('city.chennai', 'hi', 'चेन्नई'),
       seed_translation('city.mumbai', 'hi', 'मुंबई'), seed_translation('city.new_delhi', 'hi', 'नई दिल्ली');

INSERT INTO industry (code, label_key_id)
SELECT v.code, seed_text_key('industry.' || v.code, v.name)
FROM (VALUES ('information_technology', 'Information technology'), ('logistics', 'Logistics and warehousing'), ('retail', 'Retail'),
  ('manufacturing', 'Manufacturing'), ('banking_financial_services', 'Banking and financial services'), ('healthcare', 'Healthcare'),
  ('education', 'Education'), ('hospitality', 'Hospitality'), ('construction', 'Construction'), ('telecom', 'Telecommunications'),
  ('media_events', 'Media and events'), ('automotive', 'Automotive'), ('pharmaceuticals', 'Pharmaceuticals'),
  ('ecommerce', 'E-commerce'), ('staffing_services', 'Staffing services')) AS v(code, name);

INSERT INTO job_role (code, label_key_id, industry_id)
SELECT v.code, seed_text_key('job_role.' || v.code, v.name), (SELECT id FROM industry WHERE code = v.ind)
FROM (VALUES
  ('backend_developer', 'Backend developer', 'information_technology'), ('frontend_developer', 'Frontend developer', 'information_technology'),
  ('data_analyst', 'Data analyst', 'information_technology'), ('database_administrator', 'Database administrator', 'information_technology'),
  ('qa_engineer', 'QA engineer', 'information_technology'), ('devops_engineer', 'DevOps engineer', 'information_technology'),
  ('warehouse_supervisor', 'Warehouse supervisor', 'logistics'), ('delivery_executive', 'Delivery executive', 'logistics'),
  ('forklift_operator', 'Forklift operator', 'logistics'), ('store_manager', 'Store manager', 'retail'),
  ('sales_associate', 'Sales associate', 'retail'), ('machine_operator', 'Machine operator', 'manufacturing'),
  ('quality_inspector', 'Quality inspector', 'manufacturing'), ('relationship_manager', 'Relationship manager', 'banking_financial_services'),
  ('loan_officer', 'Loan officer', 'banking_financial_services'), ('staff_nurse', 'Staff nurse', 'healthcare'),
  ('lab_technician', 'Lab technician', 'healthcare'), ('teacher', 'Teacher', 'education'), ('chef', 'Chef', 'hospitality'),
  ('front_office_executive', 'Front office executive', 'hospitality'), ('site_engineer', 'Site engineer', 'construction'),
  ('electrician', 'Electrician', 'construction'), ('photographer', 'Photographer', 'media_events'),
  ('event_coordinator', 'Event coordinator', 'media_events'), ('service_technician', 'Service technician', 'automotive'),
  ('medical_representative', 'Medical representative', 'pharmaceuticals'), ('customer_support_executive', 'Customer support executive', NULL),
  ('accountant', 'Accountant', NULL), ('hr_executive', 'HR executive', NULL), ('graduate_trainee', 'Graduate trainee', NULL)
) AS v(code, name, ind);

INSERT INTO skill (code, label_key_id)
SELECT v.code, seed_text_key('skill.' || replace(replace(v.code, '+', 'plus'), '#', 'sharp'), v.name)
FROM (VALUES ('programming', 'Programming'), ('databases', 'Databases'), ('logistics_operations', 'Logistics operations'),
  ('customer_facing', 'Customer facing'), ('trades', 'Skilled trades'), ('creative', 'Creative'), ('office', 'Office and finance'),
  ('healthcare_care', 'Healthcare')) AS v(code, name);
INSERT INTO skill (code, label_key_id, parent_skill_id)
SELECT v.code, seed_text_key('skill.' || replace(replace(v.code, '+', 'plus'), '#', 'sharp'), v.name), (SELECT id FROM skill WHERE code = v.parent)
FROM (VALUES
  ('java', 'Java', 'programming'), ('python', 'Python', 'programming'), ('javascript', 'JavaScript', 'programming'),
  ('typescript', 'TypeScript', 'programming'), ('c#', 'C#', 'programming'), ('go', 'Go', 'programming'), ('react', 'React', 'programming'),
  ('postgresql', 'PostgreSQL', 'databases'), ('mysql', 'MySQL', 'databases'), ('sql', 'SQL', 'databases'), ('mongodb', 'MongoDB', 'databases'),
  ('inventory_management', 'Inventory management', 'logistics_operations'), ('forklift_operation', 'Forklift operation', 'logistics_operations'),
  ('route_planning', 'Route planning', 'logistics_operations'), ('two_wheeler_driving', 'Two-wheeler driving', 'logistics_operations'),
  ('customer_service', 'Customer service', 'customer_facing'), ('sales', 'Sales', 'customer_facing'), ('tamil_communication', 'Tamil communication', 'customer_facing'),
  ('hindi_communication', 'Hindi communication', 'customer_facing'), ('english_communication', 'English communication', 'customer_facing'),
  ('electrical_wiring', 'Electrical wiring', 'trades'), ('welding', 'Welding', 'trades'), ('cnc_operation', 'CNC operation', 'trades'),
  ('photography', 'Photography', 'creative'), ('video_editing', 'Video editing', 'creative'), ('graphic_design', 'Graphic design', 'creative'),
  ('event_management', 'Event management', 'creative'), ('tally', 'Tally accounting', 'office'), ('excel', 'Excel', 'office'),
  ('gst_filing', 'GST filing', 'office'), ('payroll', 'Payroll', 'office'), ('patient_care', 'Patient care', 'healthcare_care'),
  ('phlebotomy', 'Phlebotomy', 'healthcare_care'), ('first_aid', 'First aid', 'healthcare_care')
) AS v(code, name, parent);

INSERT INTO qualification (code, label_key_id, level_rank)
SELECT v.code, seed_text_key('qualification.' || v.code, v.name), v.rnk
FROM (VALUES ('sslc', 'Secondary school (10th)', 1), ('hsc', 'Higher secondary (12th)', 2), ('iti', 'ITI certificate', 3),
  ('diploma', 'Diploma', 4), ('bsc', 'BSc', 5), ('bcom', 'BCom', 5), ('ba', 'BA', 5), ('bca', 'BCA', 5), ('be_btech', 'BE / BTech', 5),
  ('mba', 'MBA', 6), ('mca', 'MCA', 6), ('me_mtech', 'ME / MTech', 6), ('msc', 'MSc', 6), ('nursing_bsc', 'BSc Nursing', 5),
  ('phd', 'PhD', 8)) AS v(code, name, rnk);

INSERT INTO platform_setting (setting_key, value_integer, description) VALUES
  ('default_max_devices_per_user', 3, 'Device limit for users without a licence seat (candidates, gig workers).'),
  ('erasure_notice_days', 30, 'Days between an erasure request and completion (NFR-15).'),
  ('inactivity_retention_days', 1095, 'Days of inactivity before candidate data is erased (A-15).'),
  ('session_idle_days', 30, 'Idle days after which the scheduler ends a session (WF-10).');

INSERT INTO plan (code, label_key_id, billing_period_id, price_amount, currency_id, max_users, max_devices_per_user)
SELECT v.code, seed_text_key('plan.' || v.code, v.name), lookup_id('billing_period', v.period), v.price, (SELECT id FROM currency WHERE code = 'INR'), v.users, v.devices
FROM (VALUES ('sample_starter_monthly', 'Starter (sample)', 'monthly', 4999.00, 2, 2),
             ('sample_team_annual', 'Team (sample)', 'annual', 120000.00, 10, 2),
             ('sample_enterprise_annual', 'Enterprise (sample)', 'annual', 600000.00, 100, 3),
             ('sample_consultant_monthly', 'Consultant (sample)', 'monthly', 1999.00, 1, 2)) AS v(code, name, period, price, users, devices);
INSERT INTO plan_entitlement (plan_id, entitlement_type_id, quantity_per_period, extra_credit_cost)
SELECT p.id, lookup_id('entitlement_type', e.code), e.qty * CASE p.code WHEN 'sample_enterprise_annual' THEN 20 WHEN 'sample_team_annual' THEN 5 ELSE 1 END, e.cost
FROM plan p CROSS JOIN (VALUES ('job_posting', 5, 10), ('profile_download', 50, 2), ('outreach_message', 200, 1), ('gig_posting', 10, 5)) AS e(code, qty, cost);

INSERT INTO resume_template (code, label_key_id, language_id)
SELECT v.code, seed_text_key('resume_template.' || v.code, v.name), (SELECT id FROM language WHERE code = v.lang)
FROM (VALUES ('classic_one_page', 'Classic one page', 'en'), ('modern_two_column', 'Modern two column', 'en'), ('fresher_simple', 'Fresher simple', 'en'),
             ('classic_tamil', 'Classic (Tamil)', 'ta'), ('classic_hindi', 'Classic (Hindi)', 'hi')) AS v(code, name, lang);

INSERT INTO assessment (code, label_key_id, skill_id, max_score)
SELECT 'assess_' || s.code, seed_text_key('assessment.' || replace(s.code, '#', 'sharp'), ui_text(s.label_key_id, 'en') || ' basics'), s.id, 100
FROM skill s WHERE s.parent_skill_id IS NOT NULL AND s.code IN ('java', 'python', 'sql', 'postgresql', 'excel', 'tally', 'customer_service', 'english_communication', 'inventory_management', 'first_aid');

INSERT INTO course (code, label_key_id, provider_name, skill_id, duration_hours)
SELECT 'course_' || s.code, seed_text_key('course.' || replace(s.code, '#', 'sharp'), ui_text(s.label_key_id, 'en') || ' foundation'), 'Sample Learning Partner', s.id, 12
FROM skill s WHERE s.code IN ('python', 'sql', 'excel', 'tally', 'gst_filing', 'customer_service', 'photography', 'forklift_operation');

INSERT INTO faq (question_key_id, answer_key_id, category_code, sort_order, is_published)
VALUES (seed_text_key('faq.credits.question', 'What is a credit?'), seed_text_key('faq.credits.answer', 'Credits pay for profile downloads, outreach messages and postings beyond your plan.'), 'payments', 10, true),
       (seed_text_key('faq.block.question', 'How do I hide my profile from my current employer?'), seed_text_key('faq.block.answer', 'Block the company from your privacy settings; its recruiters will no longer find you.'), 'privacy', 20, true);
SELECT seed_translation('faq.block.question', 'ta', 'என் தற்போதைய நிறுவனத்திடமிருந்து என் சுயவிவரத்தை எப்படி மறைப்பது?');

-- UI keys used by notifications.
SELECT seed_text_key('notification.' || code || '.title', initcap(replace(code, '_', ' '))) FROM notification_type;
