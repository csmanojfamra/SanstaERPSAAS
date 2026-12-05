-- Tenant commercial billing: invoice, AMC, and payment receipts.

CREATE TABLE "TrustBilling" (
    "id" TEXT NOT NULL,
    "trust_id" TEXT NOT NULL,
    "invoice_amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "amc_amount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "amc_start" DATE,
    "amc_end" DATE,
    "due_date" DATE,
    "notes" TEXT,
    "suspended_for_dues" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "TrustBilling_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "TrustBilling_trust_id_key" ON "TrustBilling"("trust_id");

ALTER TABLE "TrustBilling"
ADD CONSTRAINT "TrustBilling_trust_id_fkey"
FOREIGN KEY ("trust_id") REFERENCES "Trust"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "TrustPayment" (
    "id" TEXT NOT NULL,
    "trust_id" TEXT NOT NULL,
    "billing_id" TEXT NOT NULL,
    "receipt_number" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "payment_date" DATE NOT NULL,
    "payment_mode" TEXT NOT NULL DEFAULT 'NEFT',
    "reference_no" TEXT,
    "notes" TEXT,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "TrustPayment_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "TrustPayment_receipt_number_key" ON "TrustPayment"("receipt_number");
CREATE INDEX "TrustPayment_trust_id_payment_date_idx" ON "TrustPayment"("trust_id", "payment_date");

ALTER TABLE "TrustPayment"
ADD CONSTRAINT "TrustPayment_trust_id_fkey"
FOREIGN KEY ("trust_id") REFERENCES "Trust"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "TrustPayment"
ADD CONSTRAINT "TrustPayment_billing_id_fkey"
FOREIGN KEY ("billing_id") REFERENCES "TrustBilling"("id") ON DELETE CASCADE ON UPDATE CASCADE;
