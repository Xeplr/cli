-- Email templates (the menu row @xeplr/email's migrations-auth makes, for
-- Super Admin, CompanyAdmin and Admin): its place among Home's tiles, before
-- Flows (90); only where nobody has ordered it yet. Idempotent.
UPDATE "menus" SET "sortOrder" = 80 WHERE name = 'Email templates' AND "sortOrder" IS NULL;
