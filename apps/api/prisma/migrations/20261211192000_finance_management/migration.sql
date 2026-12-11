CREATE TYPE "RefundStatus" AS ENUM (
  'REQUESTED',
  'UNDER_REVIEW',
  'APPROVED',
  'PROCESSING',
  'SUCCEEDED',
  'FAILED',
  'REJECTED'
);

CREATE TYPE "FinancialAnomalyType" AS ENUM (
  'DOUBLE_PAYMENT',
  'PAID_PURCHASE_WITHOUT_ACCESS_PASS',
  'DUPLICATE_PROVIDER_REFERENCE',
  'AMOUNT_MISMATCH',
  'CURRENCY_MISMATCH',
  'STALE_PENDING_PAYMENT',
  'UNPROCESSED_PROVIDER_EVENT'
);

CREATE TYPE "FinancialAnomalySeverity" AS ENUM ('CRITICAL', 'ERROR', 'WARNING', 'INFO');
CREATE TYPE "FinancialAnomalyStatus" AS ENUM ('OPEN', 'INVESTIGATING', 'RESOLVED', 'IGNORED_WITH_REASON');

CREATE TABLE "Refund" (
  "id" UUID NOT NULL,
  "paymentId" UUID NOT NULL,
  "amount" INTEGER NOT NULL,
  "currency" VARCHAR(3) NOT NULL DEFAULT 'XOF',
  "reason" VARCHAR(200) NOT NULL,
  "justification" VARCHAR(2000) NOT NULL,
  "status" "RefundStatus" NOT NULL DEFAULT 'REQUESTED',
  "providerRefundReference" TEXT,
  "externalProofReference" TEXT,
  "resolutionNote" VARCHAR(2000),
  "requestedByAdminId" UUID NOT NULL,
  "approvedByAdminId" UUID,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "completedAt" TIMESTAMP(3),
  CONSTRAINT "Refund_pkey" PRIMARY KEY ("id")
);
ALTER TABLE "Refund" ADD CONSTRAINT "Refund_amount_positive_check" CHECK ("amount" > 0);

CREATE UNIQUE INDEX "Refund_providerRefundReference_key" ON "Refund"("providerRefundReference");
CREATE INDEX "Refund_paymentId_status_createdAt_idx" ON "Refund"("paymentId", "status", "createdAt");
CREATE INDEX "Refund_status_createdAt_idx" ON "Refund"("status", "createdAt");
CREATE INDEX "Refund_status_completedAt_idx" ON "Refund"("status", "completedAt");

ALTER TABLE "Refund"
  ADD CONSTRAINT "Refund_paymentId_fkey"
  FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "Refund_requestedByAdminId_fkey"
  FOREIGN KEY ("requestedByAdminId") REFERENCES "AdminUser"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "Refund_approvedByAdminId_fkey"
  FOREIGN KEY ("approvedByAdminId") REFERENCES "AdminUser"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "FinancialAnomaly" (
  "id" UUID NOT NULL,
  "fingerprint" TEXT NOT NULL,
  "anomalyType" "FinancialAnomalyType" NOT NULL,
  "severity" "FinancialAnomalySeverity" NOT NULL,
  "relatedPurchaseId" UUID,
  "relatedPaymentId" UUID,
  "status" "FinancialAnomalyStatus" NOT NULL DEFAULT 'OPEN',
  "description" TEXT NOT NULL,
  "resolutionNote" VARCHAR(2000),
  "detectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "resolvedAt" TIMESTAMP(3),
  CONSTRAINT "FinancialAnomaly_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "FinancialAnomaly_fingerprint_key" ON "FinancialAnomaly"("fingerprint");
CREATE INDEX "FinancialAnomaly_status_severity_detectedAt_idx" ON "FinancialAnomaly"("status", "severity", "detectedAt");
CREATE INDEX "FinancialAnomaly_relatedPurchaseId_detectedAt_idx" ON "FinancialAnomaly"("relatedPurchaseId", "detectedAt");
CREATE INDEX "FinancialAnomaly_relatedPaymentId_detectedAt_idx" ON "FinancialAnomaly"("relatedPaymentId", "detectedAt");

ALTER TABLE "FinancialAnomaly"
  ADD CONSTRAINT "FinancialAnomaly_relatedPurchaseId_fkey"
  FOREIGN KEY ("relatedPurchaseId") REFERENCES "Purchase"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "FinancialAnomaly_relatedPaymentId_fkey"
  FOREIGN KEY ("relatedPaymentId") REFERENCES "Payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "Payment_status_createdAt_idx" ON "Payment"("status", "createdAt");
CREATE INDEX "Payment_status_provider_confirmedAt_idx" ON "Payment"("status", "provider", "confirmedAt");
