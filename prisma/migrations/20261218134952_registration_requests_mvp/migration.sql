-- AlterTable
ALTER TABLE "demandes_inscription" ADD COLUMN     "decidedByUserId" UUID,
ADD COLUMN     "fonctionResponsable" TEXT,
ADD COLUMN     "message" TEXT,
ADD COLUMN     "pays" TEXT,
ADD COLUMN     "siteWeb" TEXT;

-- AddForeignKey
ALTER TABLE "demandes_inscription" ADD CONSTRAINT "demandes_inscription_decidedByUserId_fkey" FOREIGN KEY ("decidedByUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
