-- v2.1: engagement tracking, attribution and burst detection.
-- Additive only: every new column is nullable or has a constant default, so
-- the migration is safe on a populated database and old rows stay valid.

-- events: per-view engagement and click details.
ALTER TABLE events ADD COLUMN ref TEXT;                 -- page_view: ?ref= / utm_source attribution tag
ALTER TABLE events ADD COLUMN touch_points INTEGER;     -- page_view: navigator.maxTouchPoints (browser-reported)
ALTER TABLE events ADD COLUMN active_ms INTEGER;        -- page_view: max active (interacting) time from page_exit/engaged
ALTER TABLE events ADD COLUMN max_scroll_pct INTEGER;   -- page_view: deepest scroll from page_exit/engaged
ALTER TABLE events ADD COLUMN interacted INTEGER;       -- page_view: a trusted pointer/touch/key event happened
ALTER TABLE events ADD COLUMN engage_trigger TEXT;      -- engaged: active_time | scroll | click
ALTER TABLE events ADD COLUMN link_kind TEXT;           -- link_click: resume | email | linkedin | ...
ALTER TABLE events ADD COLUMN link_target TEXT;         -- link_click: host+path or site path (no query)

-- Session-burst detection: several new sessions from one network in seconds.
CREATE INDEX IF NOT EXISTS idx_events_asn ON events(asn, received_at);

-- sessions: attribution and engagement roll-up.
ALTER TABLE sessions ADD COLUMN ref TEXT;                                  -- first ref seen in the session
ALTER TABLE sessions ADD COLUMN asn INTEGER;
ALTER TABLE sessions ADD COLUMN engaged INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sessions ADD COLUMN engaged_at TEXT;
ALTER TABLE sessions ADD COLUMN engage_trigger TEXT;
ALTER TABLE sessions ADD COLUMN total_active_ms INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sessions ADD COLUMN max_scroll_pct INTEGER NOT NULL DEFAULT 0;  -- deepest scroll on any page
ALTER TABLE sessions ADD COLUMN clicks_json TEXT NOT NULL DEFAULT '[]';     -- [{kind, target, page}], capped at 20
