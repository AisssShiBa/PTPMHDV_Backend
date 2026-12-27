INSERT INTO "Wallet" (
  "ownerType",
  "systemCode",
  "balance",
  "heldBalance",
  "currency",
  "status",
  "kycTier",
  "createdAt",
  "updatedAt"
)
VALUES ('SYSTEM', 'PROMO', 0, 0, 'VND', 'ACTIVE', 0, NOW(), NOW())
ON CONFLICT ("systemCode") DO NOTHING;
