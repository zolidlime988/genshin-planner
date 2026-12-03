-- A versioned, read-only catalog guide. Prerelease rows do not create active farming costs.
ALTER TABLE characters ADD COLUMN material_guide TEXT;
