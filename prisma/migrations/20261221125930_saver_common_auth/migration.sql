-- AlterTable
ALTER TABLE "users" ADD COLUMN     "mustChangePassword" BOOLEAN NOT NULL DEFAULT false;

-- CreateIndex
CREATE UNIQUE INDEX "epargnants_clientCode_key" ON "epargnants"("clientCode");

-- Reprise : les comptes epargnants existants doivent changer leur mot de passe
UPDATE "users"
SET "mustChangePassword" = true
WHERE "id" IN (
  SELECT "userId"
  FROM "epargnants"
  WHERE "userId" IS NOT NULL
);
