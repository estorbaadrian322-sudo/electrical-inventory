-- Migration 001: Branch Support

ALTER TABLE locations
ADD COLUMN branch_id INTEGER
REFERENCES branches(id);

ALTER TABLE teams
ADD COLUMN branch_id INTEGER
REFERENCES branches(id);

CREATE INDEX IF NOT EXISTS idx_locations_branch
ON locations(branch_id);

CREATE INDEX IF NOT EXISTS idx_teams_branch
ON teams(branch_id); 