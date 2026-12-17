-- Any number of support contacts per website: [{ "type": "whatsapp", "value": "01XXXXXXXXX" }, …].
-- "supportNumber" is copied over and stays, unused, so the version running during a deploy keeps working.
ALTER TABLE "Website" ADD COLUMN "supportContacts" JSONB NOT NULL DEFAULT '[]';

UPDATE "Website"
SET "supportContacts" = jsonb_build_array(jsonb_build_object('type', 'phone', 'value', "supportNumber"))
WHERE "supportNumber" <> '';
