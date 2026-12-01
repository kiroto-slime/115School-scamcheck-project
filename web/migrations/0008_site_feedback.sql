-- 每次送件使用獨立識別碼防止重複寫入，不關聯研究編號、查核或裝置。
CREATE TABLE site_feedback (
  submission_id TEXT PRIMARY KEY NOT NULL,
  feature TEXT NOT NULL,
  rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 10),
  suggestion TEXT NOT NULL,
  consent_version TEXT NOT NULL,
  is_demo INTEGER NOT NULL CHECK(is_demo IN (0, 1)),
  submitted_day TEXT NOT NULL,
  keep_until TEXT NOT NULL
);
CREATE INDEX site_feedback_expiry ON site_feedback(keep_until);
CREATE INDEX site_feedback_dataset_day ON site_feedback(is_demo, submitted_day);
