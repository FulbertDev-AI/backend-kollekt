-- AlterTable
ALTER TABLE "institutions" ADD COLUMN     "accentColor" TEXT DEFAULT '#C8E6D7',
ADD COLUMN     "backgroundColor" TEXT DEFAULT '#F6F8F7',
ADD COLUMN     "commercialName" TEXT,
ADD COLUMN     "secondaryColor" TEXT DEFAULT '#E8F2EE';
