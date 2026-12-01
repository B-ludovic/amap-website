-- Nom du point de retrait aligné sur la graphie du diocèse : « Saint-François-de-Sales ».
UPDATE "PickupLocation"
SET "name" = 'Paroisse Saint-François-de-Sales',
    "updatedAt" = NOW()
WHERE "name" IN ('Paroisse Saint François de Sales', 'Paroisse Saint-François de Sales');
