-- 001: personal relationship notes per client + colors/products used per estimate (additive, no data loss)
ALTER TABLE clients ADD COLUMN personal_notes TEXT;
ALTER TABLE estimates ADD COLUMN colors_used TEXT;
