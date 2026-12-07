INSERT INTO gw_role (code, name) VALUES
  ('student', 'Student'),
  ('teacher', 'Teacher / Mentor'),
  ('procurement', 'Procurement Officer'),
  ('finance', 'Finance Officer'),
  ('lab_manager', 'Laboratory Manager'),
  ('second_leader', 'Second Leader'),
  ('third_dean', 'Third Dean'),
  ('first_dean', 'First Dean')
ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name;
