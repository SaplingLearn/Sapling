-- Enable the first-login tour by default while preserving admin overrides.
INSERT INTO feature_flags (key, default_variant) VALUES ('first_login_tour', 'on')
ON CONFLICT (key) DO NOTHING;
