-- AlterTable
ALTER TABLE "epargnants" ADD COLUMN     "pinHash" TEXT,
ADD COLUMN     "pinMustChange" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "pinUpdatedAt" TIMESTAMP(3);
