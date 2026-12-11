-- CreateTable
CREATE TABLE "AccountArchive" (
    "id" TEXT NOT NULL,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "deletedAt" TIMESTAMP(3) NOT NULL,
    "archivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "eraseAfter" TIMESTAMP(3) NOT NULL,
    "content" JSONB NOT NULL,

    CONSTRAINT "AccountArchive_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "AccountArchive_eraseAfter_idx" ON "AccountArchive"("eraseAfter");
