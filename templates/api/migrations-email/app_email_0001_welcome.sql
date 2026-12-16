-- app_email_0001_welcome.sql — an EXAMPLE email every company starts from
-- (the app's own: mtId1 = mtId2 = '*'), so Email templates is not empty: open
-- it to see the designer, or Make a copy… to start another. Send one from
-- code with email.renderTemplate('Welcome', { name, link }, { mtId1 }) and
-- @xeplr/actions sendEmail. Insert-if-absent, so a re-run never puts back
-- wording someone changed. Filenames here are distinct from @xeplr/email's
-- own (one ledger).

INSERT INTO "email_templates" (id, name, description, subject, variables, document, "isActive", "mtId1", "mtId2", "recordCreatedDate")
SELECT substr(md5(random()::text), 1, 24), 'Welcome', 'An example email. Change it, copy it, or remove it.',
  'Welcome, {{name}}',
  '[{"name": "name", "description": "Who it goes to", "required": true}, {"name": "link", "description": "A link into the app", "required": true}]'::jsonb,
  '{"kind": "xeplr-email", "version": 1, "id": "welcome", "name": "Welcome", "subject": "Welcome, {{name}}", "preheader": "Good to have you with us.", "blocks": [{"id": "b1", "type": "heading", "props": {"text": "Welcome, {{name}}", "level": 1}}, {"id": "b2", "type": "text", "props": {"text": "This is an example email. Open it in Email templates to change what it says, or Make a copy\u2026 to start another.\n\nThe values offered as you type {{ are the ones the code that sends it fills in."}}, {"id": "b3", "type": "button", "props": {"label": "Open the app", "href": "{{link}}"}}]}'::jsonb,
  true, '*', '*', now()
WHERE NOT EXISTS (SELECT 1 FROM "email_templates" WHERE name = 'Welcome' AND "mtId1" = '*' AND "mtId2" = '*' AND "isActive");
