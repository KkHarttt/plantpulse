ALTER TABLE "Notification"
ADD CONSTRAINT "Notification_issueId_fkey"
FOREIGN KEY ("issueId") REFERENCES "Issue"("id")
ON DELETE SET NULL ON UPDATE CASCADE;
