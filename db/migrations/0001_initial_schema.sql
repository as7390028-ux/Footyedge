-- Football Lab initial PostgreSQL schema.
-- Production rows are constrained to the 2026/27 season and the 11 approved competitions.
-- Historical model research must use a physically/logically separate database or schema.

create extension if not exists pgcrypto;

create table if not exists competitions (
  id uuid primary key default gen_random_uuid(),
  provider varchar(80) not null default 'pitchapi',
  provider_competition_id text,
  competition_key text not null unique check (competition_key in (
    'premier-league','la-liga','bundesliga','serie-a','ligue-1',
    'uefa-champions-league','uefa-europa-league','uefa-conference-league',
    'super-lig','eredivisie','saudi-pro-league'
  )),
  name text not null,
  country text not null,
  created_at timestamptz not null default now(),
  unique(provider, provider_competition_id)
);

create table if not exists seasons (
  id uuid primary key default gen_random_uuid(),
  provider varchar(80) not null default 'pitchapi',
  provider_season_id text,
  name text not null check (name = '2026/27'),
  start_date date not null check (start_date = date '2026-07-01'),
  end_date date not null check (end_date = date '2027-06-30'),
  is_production boolean not null default true check (is_production = true),
  unique(provider, provider_season_id),
  unique(name, start_date, end_date)
);

create table if not exists teams (
  id uuid primary key default gen_random_uuid(),
  provider varchar(80) not null default 'pitchapi',
  provider_team_id text not null,
  name text not null,
  short_name text,
  country text,
  logo_url text,
  created_at timestamptz not null default now(),
  unique(provider, provider_team_id)
);

create table if not exists players (
  id uuid primary key default gen_random_uuid(),
  provider varchar(80) not null default 'pitchapi',
  provider_player_id text not null,
  full_name text not null,
  date_of_birth date,
  nationality text,
  position text,
  preferred_foot text,
  height_cm numeric(5,1),
  created_at timestamptz not null default now(),
  unique(provider, provider_player_id)
);

create table if not exists competition_teams (
  competition_id uuid not null references competitions(id),
  season_id uuid not null references seasons(id),
  team_id uuid not null references teams(id),
  primary key (competition_id, season_id, team_id)
);

create table if not exists matches (
  id uuid primary key default gen_random_uuid(),
  provider varchar(80) not null default 'pitchapi',
  provider_match_id text not null,
  competition_id uuid not null references competitions(id),
  season_id uuid not null references seasons(id),
  home_team_id uuid not null references teams(id),
  away_team_id uuid not null references teams(id),
  kickoff_at timestamptz,
  status text not null default 'scheduled',
  home_score integer,
  away_score integer,
  half_time_home_score integer,
  half_time_away_score integer,
  venue text,
  referee text,
  attendance integer,
  source_updated_at timestamptz,
  imported_at timestamptz not null default now(),
  unique(provider, provider_match_id),
  check (home_team_id <> away_team_id)
);

create index if not exists matches_season_competition_kickoff
  on matches(season_id, competition_id, kickoff_at);

create table if not exists match_events (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references matches(id) on delete cascade,
  provider_event_id text,
  event_type text not null,
  minute integer,
  added_time integer,
  team_id uuid references teams(id),
  player_id uuid references players(id),
  related_player_id uuid references players(id),
  outcome text,
  x numeric(7,3),
  y numeric(7,3),
  raw_payload jsonb not null default '{}'::jsonb,
  unique(match_id, provider_event_id)
);

create table if not exists match_lineups (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references matches(id) on delete cascade,
  team_id uuid not null references teams(id),
  player_id uuid not null references players(id),
  is_starting boolean not null,
  shirt_number integer,
  position text,
  formation_position text,
  captain boolean not null default false,
  lineup_status text not null default 'unknown',
  unique(match_id, team_id, player_id)
);

create table if not exists team_match_stats (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references matches(id) on delete cascade,
  team_id uuid not null references teams(id),
  period text not null default 'match',
  metrics jsonb not null default '{}'::jsonb,
  source_updated_at timestamptz,
  unique(match_id, team_id, period)
);

create table if not exists player_match_stats (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references matches(id) on delete cascade,
  team_id uuid not null references teams(id),
  player_id uuid not null references players(id),
  minutes_played integer,
  metrics jsonb not null default '{}'::jsonb,
  source_updated_at timestamptz,
  unique(match_id, player_id)
);

create table if not exists shots (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references matches(id) on delete cascade,
  provider_shot_id text,
  team_id uuid not null references teams(id),
  player_id uuid references players(id),
  minute integer,
  x numeric(7,3),
  y numeric(7,3),
  xg numeric(8,5),
  xgot numeric(8,5),
  outcome text,
  body_part text,
  situation text,
  raw_payload jsonb not null default '{}'::jsonb,
  unique(match_id, provider_shot_id)
);

create table if not exists standings (
  id uuid primary key default gen_random_uuid(),
  competition_id uuid not null references competitions(id),
  season_id uuid not null references seasons(id),
  team_id uuid not null references teams(id),
  table_group text not null default 'overall',
  rank integer not null,
  played integer not null default 0,
  won integer not null default 0,
  drawn integer not null default 0,
  lost integer not null default 0,
  goals_for integer not null default 0,
  goals_against integer not null default 0,
  points integer not null default 0,
  source_updated_at timestamptz,
  unique(competition_id, season_id, team_id, table_group)
);

create table if not exists raw_api_responses (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  endpoint text not null,
  request_params jsonb not null default '{}'::jsonb,
  response_body jsonb not null,
  response_status integer,
  fetched_at timestamptz not null default now(),
  related_match_provider_id text
);

create table if not exists import_runs (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  job_name text not null,
  status text not null,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  requests_used integer not null default 0,
  records_inserted integer not null default 0,
  records_updated integer not null default 0,
  records_skipped integer not null default 0,
  error_summary text
);

create table if not exists data_quality_issues (
  id uuid primary key default gen_random_uuid(),
  entity_type text not null,
  entity_provider_id text,
  field_name text,
  issue_type text not null,
  details jsonb not null default '{}'::jsonb,
  detected_at timestamptz not null default now(),
  resolved_at timestamptz
);

create table if not exists prediction_runs (
  id uuid primary key default gen_random_uuid(),
  match_id uuid not null references matches(id),
  model_name text not null,
  model_version text not null,
  probabilities jsonb not null,
  expected_goals jsonb,
  scoreline_distribution jsonb,
  feature_snapshot jsonb not null default '{}'::jsonb,
  generated_at timestamptz not null default now()
);

-- Seed the allowlist. Provider competition IDs are deliberately left unmapped
-- until verified from the user's PitchAPI account/documentation.
insert into competitions (competition_key, name, country) values
 ('premier-league','Premier League','England'),
 ('la-liga','La Liga','Spain'),
 ('bundesliga','Bundesliga','Germany'),
 ('serie-a','Serie A','Italy'),
 ('ligue-1','Ligue 1','France'),
 ('uefa-champions-league','UEFA Champions League','Europe'),
 ('uefa-europa-league','UEFA Europa League','Europe'),
 ('uefa-conference-league','UEFA Conference League','Europe'),
 ('super-lig','Süper Lig','Türkiye'),
 ('eredivisie','Eredivisie','Netherlands'),
 ('saudi-pro-league','Saudi Pro League','Saudi Arabia')
on conflict (competition_key) do nothing;

insert into seasons (name, start_date, end_date, is_production)
values ('2026/27', date '2026-07-01', date '2027-06-30', true)
on conflict (name, start_date, end_date) do nothing;

-- IMPORTANT: Enable RLS and add user/role policies before connecting application
-- routes. The auth provider and user membership model are intentionally pending.
