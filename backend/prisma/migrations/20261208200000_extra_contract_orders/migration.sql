-- CreateEnum
CREATE TYPE "ExtraContractSeasonStatus" AS ENUM ('DRAFT', 'OPEN', 'CLOSED');

-- CreateEnum
CREATE TYPE "ExtraContractOrderStatus" AS ENUM ('PENDING', 'ACCEPTED', 'REJECTED', 'WITHDRAWN');

-- CreateTable
CREATE TABLE "ExtraContractSeason" (
    "id" TEXT NOT NULL,
    "kind" "ExtraContractKind" NOT NULL,
    "label" TEXT NOT NULL,
    "producerId" TEXT NOT NULL,
    "maxChequeCount" INTEGER NOT NULL DEFAULT 1,
    "chequePayee" TEXT NOT NULL,
    "status" "ExtraContractSeasonStatus" NOT NULL DEFAULT 'DRAFT',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExtraContractSeason_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExtraContractDate" (
    "id" TEXT NOT NULL,
    "seasonId" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExtraContractDate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExtraContractProduct" (
    "id" TEXT NOT NULL,
    "seasonId" TEXT NOT NULL,
    "family" TEXT,
    "label" TEXT NOT NULL,
    "description" TEXT,
    "unitPriceCents" INTEGER NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExtraContractProduct_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExtraContractOrder" (
    "id" TEXT NOT NULL,
    "number" TEXT,
    "userId" TEXT NOT NULL,
    "seasonId" TEXT NOT NULL,
    "status" "ExtraContractOrderStatus" NOT NULL DEFAULT 'PENDING',
    "chequeCount" INTEGER NOT NULL,
    "notes" TEXT,
    "adminNotes" TEXT,
    "totalCents" INTEGER NOT NULL,
    "processedAt" TIMESTAMP(3),
    "processedBy" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ExtraContractOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExtraContractOrderLine" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "dateId" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "unitPriceCents" INTEGER NOT NULL,

    CONSTRAINT "ExtraContractOrderLine_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ExtraContractSeason_kind_status_idx" ON "ExtraContractSeason"("kind", "status");

-- CreateIndex
CREATE INDEX "ExtraContractSeason_producerId_idx" ON "ExtraContractSeason"("producerId");

-- CreateIndex
CREATE UNIQUE INDEX "ExtraContractDate_seasonId_date_key" ON "ExtraContractDate"("seasonId", "date");

-- CreateIndex
CREATE INDEX "ExtraContractProduct_seasonId_position_idx" ON "ExtraContractProduct"("seasonId", "position");

-- CreateIndex
CREATE UNIQUE INDEX "ExtraContractOrder_number_key" ON "ExtraContractOrder"("number");

-- CreateIndex
CREATE INDEX "ExtraContractOrder_userId_idx" ON "ExtraContractOrder"("userId");

-- CreateIndex
CREATE INDEX "ExtraContractOrder_seasonId_status_idx" ON "ExtraContractOrder"("seasonId", "status");

-- CreateIndex
CREATE INDEX "ExtraContractOrderLine_productId_idx" ON "ExtraContractOrderLine"("productId");

-- CreateIndex
CREATE INDEX "ExtraContractOrderLine_dateId_idx" ON "ExtraContractOrderLine"("dateId");

-- CreateIndex
CREATE UNIQUE INDEX "ExtraContractOrderLine_orderId_productId_dateId_key" ON "ExtraContractOrderLine"("orderId", "productId", "dateId");

-- AddForeignKey
ALTER TABLE "ExtraContractSeason" ADD CONSTRAINT "ExtraContractSeason_producerId_fkey" FOREIGN KEY ("producerId") REFERENCES "Producer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExtraContractDate" ADD CONSTRAINT "ExtraContractDate_seasonId_fkey" FOREIGN KEY ("seasonId") REFERENCES "ExtraContractSeason"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExtraContractProduct" ADD CONSTRAINT "ExtraContractProduct_seasonId_fkey" FOREIGN KEY ("seasonId") REFERENCES "ExtraContractSeason"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExtraContractOrder" ADD CONSTRAINT "ExtraContractOrder_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExtraContractOrder" ADD CONSTRAINT "ExtraContractOrder_seasonId_fkey" FOREIGN KEY ("seasonId") REFERENCES "ExtraContractSeason"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExtraContractOrderLine" ADD CONSTRAINT "ExtraContractOrderLine_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "ExtraContractOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExtraContractOrderLine" ADD CONSTRAINT "ExtraContractOrderLine_productId_fkey" FOREIGN KEY ("productId") REFERENCES "ExtraContractProduct"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExtraContractOrderLine" ADD CONSTRAINT "ExtraContractOrderLine_dateId_fkey" FOREIGN KEY ("dateId") REFERENCES "ExtraContractDate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

