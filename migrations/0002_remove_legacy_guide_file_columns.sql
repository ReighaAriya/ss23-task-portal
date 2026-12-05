-- The portal now stores document URLs only. Remove legacy metadata used by the former R2 upload flow.
ALTER TABLE tasks DROP COLUMN guide_file_key;
ALTER TABLE tasks DROP COLUMN guide_file_name;
ALTER TABLE tasks DROP COLUMN guide_file_type;
ALTER TABLE tasks DROP COLUMN guide_file_size;
