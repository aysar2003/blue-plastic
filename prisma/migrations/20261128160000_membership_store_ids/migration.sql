-- Per-member store allow-list. Empty = all stores (unrestricted).
ALTER TABLE "memberships" ADD COLUMN IF NOT EXISTS "storeIds" TEXT[] DEFAULT ARRAY[]::TEXT[];
