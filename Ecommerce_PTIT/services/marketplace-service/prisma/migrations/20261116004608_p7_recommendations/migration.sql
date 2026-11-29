-- CreateEnum
CREATE TYPE "ProductRelationKind" AS ENUM ('BOUGHT_TOGETHER');

-- AlterTable
ALTER TABLE "categories" ADD COLUMN     "accessory_category_ids" UUID[] DEFAULT ARRAY[]::UUID[];

-- AlterTable
ALTER TABLE "products" ADD COLUMN     "sold_recent" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "product_relations" (
    "product_id" UUID NOT NULL,
    "related_id" UUID NOT NULL,
    "kind" "ProductRelationKind" NOT NULL,
    "score" INTEGER NOT NULL,
    "buyers" INTEGER NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_relations_pkey" PRIMARY KEY ("product_id","kind","related_id")
);
