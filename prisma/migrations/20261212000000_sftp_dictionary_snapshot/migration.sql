CREATE TABLE "sftp_dictionary_snapshot" (
  "account_id" UUID PRIMARY KEY REFERENCES "sftp_application"("id") ON DELETE CASCADE,
  "checked_at" TIMESTAMPTZ NOT NULL,
  "report" JSONB NOT NULL
);
