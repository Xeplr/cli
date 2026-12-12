-- The side rail's order: Home first, then the app's records, then Flows.
--
-- Without an order the rail is alphabetical, which put Home in the middle.
-- Only rows nobody has ordered are set (sortOrder IS NULL), so an order
-- chosen in Configure UI → Menu is never overwritten. Forms added to the menu
-- later have none and come after these, inside their group (ui/src/App.jsx).

UPDATE "menus" SET "sortOrder" = 10 WHERE name = 'Home'  AND "sortOrder" IS NULL;
UPDATE "menus" SET "sortOrder" = 20 WHERE name = 'Tasks' AND "sortOrder" IS NULL;
UPDATE "menus" SET "sortOrder" = 90 WHERE name = 'Flows' AND "sortOrder" IS NULL;
