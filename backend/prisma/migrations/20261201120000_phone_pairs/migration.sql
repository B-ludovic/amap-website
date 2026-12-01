-- Range les numéros déjà enregistrés sous la forme « 06 61 19 17 37 ».
-- Même règle que normalizePhone (src/utils/normalize.js), qui s'applique aux saisies suivantes.

CREATE FUNCTION "normalize_phone_pairs"(raw text) RETURNS text
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  typed    text := btrim(regexp_replace(raw, '\s+', ' ', 'g'));
  compact  text := regexp_replace(typed, '[^0-9+]', '', 'g');
  national text := compact;
BEGIN
  IF raw IS NULL THEN
    RETURN NULL;
  END IF;
  IF compact ~ '^(\+|00)33' THEN
    national := '0' || regexp_replace(regexp_replace(compact, '^(\+|00)33', ''), '^0', '');
  END IF;
  IF national ~ '^0[1-9][0-9]{8}$' THEN
    RETURN regexp_replace(national, '^(..)(..)(..)(..)(..)$', '\1 \2 \3 \4 \5');
  END IF;
  RETURN typed;
END;
$$;

UPDATE "User" SET "phone" = "normalize_phone_pairs"("phone")
WHERE "phone" IS DISTINCT FROM "normalize_phone_pairs"("phone");

UPDATE "Producer" SET "phone" = "normalize_phone_pairs"("phone")
WHERE "phone" IS DISTINCT FROM "normalize_phone_pairs"("phone");

UPDATE "SubscriptionRequest" SET "phone" = "normalize_phone_pairs"("phone")
WHERE "phone" IS DISTINCT FROM "normalize_phone_pairs"("phone");

UPDATE "ProducerInquiry" SET "phone" = "normalize_phone_pairs"("phone")
WHERE "phone" IS DISTINCT FROM "normalize_phone_pairs"("phone");

DROP FUNCTION "normalize_phone_pairs"(text);
