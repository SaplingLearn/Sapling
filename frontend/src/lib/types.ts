import type { AiLimitMode, AiTierSlug } from './aiPlanTypes';

export interface GraphNode {
  id: string;
  concept_name: string;
  mastery_score: number;
  mastery_tier: 'mastered' | 'learning' | 'struggling' | 'unexplored' | 'subject_root';
  times_studied: number;
  last_studied_at: string | null;
  /** Summed mastery-event deltas over the last 7 days (0..1 units, 0 when none); absent on older payloads. */
  week_delta?: number;
  subject: string;
  description?: string | null;
  course_id?: string | null;
  course_color?: string | null;
  color?: string | null;
  is_subject_root?: boolean;
  /** The learner model's decayed skill once the concept has a graded answer
   *  (null: not started); present only with the learning loop on, when it
   *  is also this node's mastery_score (`lib/levels.ts::applySkill`). */
  skill?: number | null;
  /** The Mastered badge: the backend's rule (≥ 98% and three strong answers). */
  skill_mastered?: boolean;
  /** The map's own stored score and tier, kept beside a skill graph's. */
  map_mastery_score?: number;
  map_mastery_tier?: GraphNode["mastery_tier"];
  x?: number;
  y?: number;
}

export interface GraphEdge {
  id: string;
  source: string;
  target: string;
  strength: number;
  /** Absent on synthesized course spokes and on older payloads. */
  relationship_type?: "related" | "prerequisite" | "builds_on" | "part_of";
}

export interface KnowledgeGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export interface GraphStats {
  total_nodes: number;
  mastered: number;
  learning: number;
  struggling: number;
  unexplored: number;
  streak: number;
}

/** PKG-14b: the tutor writes only new concepts and edges — no tutor tool moves
 *  mastery (the retired `updated_nodes` / `recommended_next` fields are gone). */
export interface GraphUpdate {
  new_nodes: { concept_name: string; subject: string; initial_mastery: number }[];
  new_edges: { source: string; target: string; strength: number }[];
}

export interface MasteryChange {
  concept: string;
  before: number;
  after: number;
}

export type TeachingMode = 'socratic' | 'expository' | 'teachback';

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
}

export interface ChatResponse {
  reply: string;
  graph_update: GraphUpdate;
  mastery_changes: MasteryChange[];
}

export interface QuizQuestion {
  id: number;
  question: string;
  options: { label: string; text: string; correct: boolean }[];
  explanation: string;
  concept_tested: string;
  difficulty: string;
}

export interface QuizResult {
  question_id: number;
  selected: string;
  correct: boolean;
  correct_answer: string;
  explanation: string;
}

export interface Assignment {
  id: string;
  title: string;
  course_name?: string;
  course_code?: string;
  course_id?: string;
  due_date: string;
  assignment_type?: string;
  notes?: string | null;
  google_event_id?: string | null;
}

export interface Room {
  id: string;
  name: string;
  invite_code: string;
  member_count: number;
  members?: RoomMember[];
}

export interface RoomMember {
  user_id: string;
  name: string;
  graph: KnowledgeGraph & { stats?: GraphStats };
}

export interface RoomOverviewData {
  room: {
    id: string; name: string; invite_code: string; created_by: string;
    // #405: real ownership, distinct from the immutable creator record.
    // Optional so rows predating the 0038 backfill still typecheck.
    owner_id?: string | null;
  };
  members: RoomMember[];
  ai_summary: string;
}

export interface RoomMessageRow {
  id: string;
  user_id: string;
  user_name: string;
  text: string | null;
  image_url: string | null;
  /** Intrinsic size of image_url; null on messages sent before #315. */
  image_width?: number | null;
  image_height?: number | null;
  created_at: string;
  reply_to_id: string | null;
  is_deleted: boolean;
  edited_at: string | null;
  reply_to: { id: string; user_name: string; text: string | null } | null;
  reactions: { emoji: string; user_ids: string[] }[];
}

export interface ConceptNote {
  name: string;
  description: string;
  /** Graph node id when the list response matched this name (W8.1c). */
  node_id?: string | null;
}

/** A128 drafting bookkeeping on `documents` (Library W8.1). */
export type CheckItemsStatus = 'pending' | 'done' | 'failed' | 'unavailable';

export interface Document {
  id: string;
  user_id: string;
  course_id: string | null;
  file_name: string;
  category: 'syllabus' | 'lecture_notes' | 'slides' | 'reading' | 'assignment' | 'study_guide' | 'other';
  summary: string | null;
  concept_notes: ConceptNote[] | null;
  /** The folder the document is filed in, or null for loose in the course. */
  folder_id?: string | null;
  /**
   * Pages in the source file, counted at upload. Null when it cannot be known
   * — a DOCX (no fixed pagination), a file that would not parse, or a document
   * uploaded before the column existed. The Library renders those as an em
   * dash and sorts them last under "Most Pages".
   */
  page_count?: number | null;
  created_at: string;
  processed_at: string | null;
  /** Where check-item drafting is; null when the loop never drafted this row. */
  check_items_status?: CheckItemsStatus | null;
  /** Set only on the Trash read. */
  deleted_at?: string | null;
  /**
   * Sapling kept the uploaded file (#1087), so the owner can open it again
   * (`documentOriginalUrl`). Absent = false: older documents, and uploads to
   * a backend with no object store, have no original.
   */
  has_original?: boolean;
  /**
   * The document has notes. Only the Library workspace (flag
   * `library_workspace`) is told; absent otherwise.
   */
  has_notes?: boolean;
  /**
   * Where the uploaded file is: `stored`; `missing` (never kept, and the
   * student can add it); `removed` (taken down or collected, never re-added);
   * `unavailable` (nothing can be shown or added here).
   */
  original_state?: OriginalState;
  /** The server can draw page one (`documentThumbnailUrl`). */
  has_preview?: boolean;
  /** An Office file the server can show as pages (`fetchDocumentPages`). */
  has_pages?: boolean;
  /** The stored file's size in bytes, when it is known. */
  original_size?: number | null;
}

export type OriginalState = 'stored' | 'missing' | 'removed' | 'unavailable';

/** A named box inside a course that holds documents. */
export interface DocFolder {
  id: string;
  user_id: string;
  /** The abstract course, or null for a folder under "No Course". */
  course_id: string | null;
  name: string;
  created_at: string;
  updated_at: string;
}

/** The editable notes document for one library document. */
export interface DocumentNotes {
  document_id: string;
  user_id: string;
  title: string;
  /** The editor's HTML body. */
  content: string;
  /** Finalized notes are read-only until the student presses Edit. */
  final: boolean;
  /**
   * The opening draft could not be written — the model was unavailable — so
   * the editor opened empty rather than the page failing. Nothing was stored,
   * so Regenerate will try again. Absent on a normal read.
   */
  draft_failed?: boolean;
  /** Notes a Regenerate replaced are kept, and can be gone back to. */
  has_earlier?: boolean;
  /** False for a New Document, which has nothing to draft notes from. */
  can_regenerate?: boolean;
  /**
   * In the Library workspace a read never writes notes: false says there are
   * none yet, and Create Notes makes them. Absent outside it.
   */
  exists?: boolean;
  /** Create Notes stopped part way, and can carry on. */
  unfinished?: boolean;
  created_at: string;
  updated_at: string;
}

/** One turn of the Ask Clov conversation, as the ask endpoint wants it. */
export interface NotesChatTurn {
  role: 'user' | 'ai';
  text: string;
}

export type RarityTier = 'common' | 'uncommon' | 'rare' | 'epic' | 'legendary';
export type CosmeticType = 'avatar_frame' | 'banner' | 'name_color' | 'title';
/** The six parts of the app a badge rewards (20261211110536_achievements_redesign.sql). */
export type AchievementCategory = 'habits' | 'practice' | 'mastery' | 'toolkit' | 'community' | 'rare';

export interface Role {
  id: string;
  name: string;
  slug: string;
  color: string;
  icon: string | null;
  description: string | null;
  is_staff_assigned: boolean;
  is_earnable: boolean;
  display_priority: number;
}

export interface UserRole {
  role: Role;
  granted_at: string;
}

export interface AchievementProgress {
  current: number;
  target: number;
}

export interface Achievement {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  icon: string | null;
  category: AchievementCategory;
  rarity: RarityTier;
  is_secret: boolean;
  progress?: AchievementProgress | null;
  xp_reward: number;
  icon_url: string | null;
  sort_order: number;
  status: 'draft' | 'live';
  /** The badge this row is a tier of, and its art; null on a row an admin
   *  made (its own badge) and on a secret not yet found. */
  track?: string | null;
  /** Its place on the badge, 1 first. */
  tier?: number | null;
  /** The line of personality under a badge. */
  lore?: string | null;
  /** All a secret badge says before it is found. */
  hint?: string | null;
  /** Only earnable at certain times (Finals Survivor). */
  is_limited?: boolean;
}

export interface UserAchievement {
  achievement: Achievement;
  earned_at: string;
  is_featured: boolean;
}

export interface Cosmetic {
  id: string;
  type: CosmeticType;
  name: string;
  slug: string;
  asset_url?: string;
  css_value?: string;
  rarity: RarityTier;
  unlock_source?: string | null;
}

export interface UserCosmetic {
  cosmetic: Cosmetic;
  unlocked_at: string;
}

export interface EquippedCosmetics {
  avatar_frame?: Cosmetic;
  banner?: Cosmetic;
  name_color?: Cosmetic;
  title?: Cosmetic;
  featured_role?: Role;
}

export interface UserStats {
  streak_count: number;
  session_count: number;
  documents_count: number;
  achievements_count: number;
}

export interface UserProfile {
  id: string;
  name: string;
  username: string | null;
  bio: string | null;
  location: string | null;
  website: string | null;
  avatar_url: string | null;
  created_at: string | null;
  year: string | null;
  majors: string[];
  minors: string[];
  school: string | null;
  /** The school the student typed (onboarding or Settings), when they are not
   * at a school Sapling knows. Only on the student's own profile; also what
   * PATCH /api/profile/{id} takes to change it (null or "" clears it). */
  school_name?: string | null;
  /** Own profile only: whether one of the student's courses is from a school
   *  Sapling lists (`school` may be a typed name). Not sent by every backend yet. */
  school_listed?: boolean;
  roles: UserRole[];
  featured_achievements: UserAchievement[];
  equipped_cosmetics: EquippedCosmetics;
  stats: UserStats;
}

export interface UserSettings {
  display_name: string | null;
  username: string | null;
  bio: string | null;
  location: string | null;
  website: string | null;
  notification_email: boolean;
  notification_push: boolean;
  notification_in_app: boolean;
  theme: string;
  font_size: string;
  accent_color: string | null;
  profile_visibility: string;
  activity_status_visible: boolean;
  // Product-analytics opt-out (PostHog), account-wide: governs the browser's
  // pageviews AND the backend's mirror (#677). The backend always sends it;
  // it stays optional only so a response without it is handled explicitly:
  // lib/analytics.ts treats it as `unset` — nothing starts in the browser,
  // the Settings switch stays usable (shown off), and it is not re-read.
  analytics_opt_out?: boolean;
}

// ── Gradebook ────────────────────────────────────────────────────────────────

export interface LetterScaleTier {
  min: number;
  letter: string;
}

export interface GradeCategory {
  id: string;
  name: string;
  weight: number;
  sort_order: number;
  // "Drop the N lowest graded assignments before averaging." 0 = no drops.
  drop_lowest: number;
  category_grade?: number | null;  // 0–1, server-computed; only on detail
}

export interface GradedAssignment {
  id: string;
  title: string;
  course_id: string;
  category_id: string | null;
  points_possible: number | null;
  points_earned: number | null;
  due_date: string | null;
  assignment_type: string | null;
  notes: string | null;
  source: "manual" | "syllabus" | "gradescope";
  gradescope_assignment_path?: string | null;
  gradescope_assignment_url?: string;
  // Bell curve fields — null when no curve applied
  curve_class_mean: number | null;
  curve_class_sd: number | null;
  curve_avg_target: number | null;
  curve_sd_delta: number | null;
}

export interface GradebookCourseSummary {
  course_id: string;
  course_code: string;
  course_name: string;
  semester: string;
  percent: number | null;
  letter: string | null;
  graded_count: number;
  total_count: number;
}

export interface GradebookSummary {
  courses: GradebookCourseSummary[];
  // Credit-weighted GPA for the requested term; null until something is graded.
  gpa: number | null;
  semester: string;
}

// One enrollment row of GET /api/gradebook/gpa. `grade_points` is null while
// the course has no graded percent yet (rendered as in-progress, excluded
// from GPA math); `credits` is null when the offering doesn't declare any.
export interface GpaCourseRow {
  course_id: string;
  /** "" for a course the student typed with no code: show course_name then. */
  course_code: string;
  /** Not sent by every backend yet; the fallback label when there is no code. */
  course_name?: string;
  semester: string;
  credits: number | null;
  percent: number | null;
  letter: string | null;
  grade_points: number | null;
}

export interface GpaReport {
  gpa: number | null;
  courses: GpaCourseRow[];
  semester: string | null;
  scope: "semester" | "cumulative";
}

export interface GradebookCourse {
  course_id: string;
  course_code: string;
  course_name: string;
  semester: string;
  percent: number | null;
  letter: string | null;
  letter_scale: LetterScaleTier[] | null;
  curve_mode: "raw" | "curved";
  curve_avg_target: number | null;
  curve_sd_delta: number | null;
  categories: GradeCategory[];
  assignments: GradedAssignment[];
  // Server-flattened list of currently-dropped assignment IDs across all
  // categories. Used by the UI to render a "dropped" badge in the list.
  dropped_assignment_ids: string[];
}

export interface ExtractedSyllabusCategory {
  name: string;
  weight: number;
}

// ── Admin portal ─────────────────────────────────────────────────────────────

export interface AllowlistEmail {
  id: string;
  email: string;
  created_at: string;
  approved_at: string | null;
  /** Set at the first approved sign-in with this email (routes/auth.py). */
  joined_at: string | null;
  joined_user_id: string | null;
  /** Delivery state of the "you're in" email to this address; null = never sent. */
  invite_status: InviteStatus | null;
  /** The linked account came in through the open gate and is unapproved: in
   *  while `open_access` is on, waiting while it is off
   *  (docs/design/open-access-gate.md). */
  open_access?: boolean;
  /** A school (BU) address. False = the "Non-BU" label; a label, never a decision. */
  school_email?: boolean;
}

/** "skipped" = Resend not configured; "suppressed" = the address unsubscribed. */
export type InviteStatus = "queued" | "sent" | "skipped" | "failed" | "suppressed";

/** GET /api/admin/email/status. When `configured` is false, emails are recorded but not sent. */
/** One personalization variable an admin can write in a broadcast as
 *  `{{key}}` or `{{key|fallback}}` (backend services/mail/variables.py). */
export interface EmailVariable {
  key: string;
  label: string;
  /** Used when the recipient has no value and the admin gave none; may be "". */
  fallback: string;
  example: string;
  /** Link variables only: the default label. Alone on its line the link
   *  renders as a button with this label; `{{key|Label}}` overrides it. */
  button?: string;
}

export interface EmailStatus {
  configured: boolean;
  from_address: string;
  /** In display order. Optional so an older backend's response still types. */
  variables?: EmailVariable[];
}

export type EmailAudienceKey =
  | "waitlist_all"
  | "waitlist_pending"
  | "waitlist_approved_not_joined"
  | "users_all";

export interface EmailAudience {
  key: EmailAudienceKey;
  label: string;
  count: number;
}

export interface EmailBroadcast {
  id: string;
  subject: string;
  audience: string;
  /** partial = some sent, some failed (or the run died part-way); skipped = nothing sent, nothing failed. */
  status: "sending" | "sent" | "partial" | "skipped" | "failed";
  recipient_count: number;
  sent_count: number;
  skipped_count: number;
  failed_count: number;
  created_at: string;
  sent_at: string | null;
  created_by: string | null;
  heartbeat_at?: string | null;
  /** `sending` with no heartbeat for a while: the run is dead and can be resumed. */
  stale?: boolean;
  /** Stale, failed or partial: `POST /broadcasts/{id}/resume` will re-run it. */
  resumable?: boolean;
}

/** POST /api/admin/email/broadcasts/preview: the real server-rendered email (a full HTML document). Sends nothing. */
export interface EmailBroadcastPreview {
  /** The subject with the calling admin's variable values filled in. */
  subject: string;
  html: string;
  /** Variable names used in the draft that aren't real variables (left as
   *  typed in the render; a send with any of them 422s). */
  unknown_variables?: string[];
}

export interface AchievementTrigger {
  id: string;
  achievement_id: string;
  trigger_type: string;
  trigger_threshold: number;
}

export interface AdminAuditEntry {
  id: string;
  actor_id: string;
  action: string;
  target_type: string;
  target_id: string | null;
  payload: Record<string, unknown>;
  created_at: string;
}

export interface AnalyticsTotals {
  users: number;
  approved: number;
  pending: number;
  admins: number;
}

export interface AnalyticsDayPoint {
  date: string;     // YYYY-MM-DD
  count: number;
}

export interface AnalyticsRoleCount {
  slug: string;
  name: string;
  color: string;
  count: number;
}

export interface AnalyticsOverview {
  totals: AnalyticsTotals;
  signups_by_day: AnalyticsDayPoint[];
  approvals_by_day: AnalyticsDayPoint[];
  role_counts: AnalyticsRoleCount[];
}

export interface AdminUserListItem {
  id: string;
  name: string;
  /** null when the stored value can't be decrypted (see `undecryptable`). */
  email: string | null;
  /** The row's email/name are sealed under a different ENCRYPTION_KEY. */
  undecryptable?: boolean;
  is_approved: boolean;
  /** Set when the account came in through the open gate (`open_access`)
   *  without an admin's approval: it is listed only while the gate is open,
   *  and goes back to the waitlist when it closes. */
  open_access_at?: string | null;
  is_admin?: boolean;
  last_sign_in_at: string | null;
  created_at: string;
  roles: Role[];
  /** The student's AI plan tier (services/ai_plans). Absent when the tier
   *  read failed: the list then shows no tier rather than a wrong one. */
  ai_tier?: AiTierSlug;
  /** That tier's name as the admins set it (Admin → Plans can rename one). */
  ai_tier_name?: string;
  ai_limit_mode?: AiLimitMode;
}

export interface PaginatedUsers {
  users: AdminUserListItem[];
  total: number;
  page: number;
  page_size: number;
}

// Admin account tools (`/api/admin/accounts`): seed by major, wipe, copy
// between environments.
export interface AdminAccountMajorCourse {
  /** BU catalog code, e.g. "CAS CS 111". */
  code: string;
  name: string;
}

// ── Seeds (docs/design/seed-unification.md) ─────────────────────────────────
// One source type, one result and one set of stages for the cloud (admin
// Account tools) and local (hold screen, Settings → Developer) seeds.

/** What a source WILL write, by kind; a key is omitted when 0. `upcoming` =
 *  assignments due within the next 14 days (a subset of `assignments`). */
export type SeedContentKey =
  | 'concepts' | 'documents' | 'assignments' | 'flashcards' | 'flashcard_sets'
  | 'quizzes' | 'study_guides' | 'tutor_sessions' | 'upcoming';
export type SeedContents = Partial<Record<SeedContentKey, number>>;

/** Everything that can fill an account: a major's pack, or the local demo. */
export interface SeedSource {
  /** Pack key, or "local_demo". */
  key: string;
  kind: 'major' | 'demo';
  label: string;
  /** One sentence. Absent from an older backend. */
  blurb?: string;
  courses: AdminAccountMajorCourse[];
  /** Absent from an older backend. */
  contents?: SeedContents;
  local_only?: boolean;
}

export type SeedStageKey = 'prepare' | 'wipe' | 'courses' | 'coursework' | 'study' | 'finish';

/** What a seed run did, rows per table. `major` is the cloud's back-compat
 *  twin of `source`. */
export interface SeedResult {
  source?: string;
  major?: string;
  wiped: AccountTableCounts;
  created: AccountTableCounts;
}

/** A major as `/meta` lists it: still `key/label/courses` for old clients,
 *  plus the SeedSource fields from a current backend. */
export interface AdminAccountMajor extends Omit<SeedSource, 'kind'> {
  kind?: SeedSource['kind'];
}

export interface AdminAccountsMeta {
  /** This backend's APP_ENV ("local" | "staging" | "production" | …). */
  env: string;
  majors: AdminAccountMajor[];
  /** Every source this environment offers. Absent from an older backend:
   *  fall back to `majors`. */
  sources?: SeedSource[];
  sync: {
    configured: boolean;
    /** The peer's APP_ENV; null when not configured or the peer is unreachable. */
    peer_env: string | null;
  };
}

/** Rows touched per table, e.g. `{ notes: 8, flashcards: 24 }`. */
export type AccountTableCounts = Record<string, number>;

export type AccountCopyDirection = "push" | "pull";

export interface AdminSeedAccountResult extends SeedResult {
  major: string;
}

export interface AdminWipeAccountResult {
  wiped: AccountTableCounts;
}

export interface AdminCopyAccountResult {
  direction: AccountCopyDirection;
  peer_env: string;
  counts: AccountTableCounts;
}

/** One enrolled course in an account summary. */
export interface AdminAccountSummaryCourse {
  code: string;
  name: string;
  term_id: string | null;
}

/**
 * What an account holds on one environment (backend
 * `services/account_summary.py`) — the review step's "will be deleted".
 * `counts` keys are table names (`enrollments`, `assignments`, `graph_nodes`,
 * `notes`, `documents`, `flashcards`, `quiz_attempts`, `sessions`,
 * `study_guides`, `xp_events`, `user_achievements`).
 */
export interface AdminAccountSummary {
  /** False: the account has never signed in on that environment. */
  exists: boolean;
  courses: AdminAccountSummaryCourse[];
  counts: AccountTableCounts;
  total_xp: number;
  /** No counted rows and no XP. */
  empty: boolean;
}

export interface AdminCopyPreviewSide {
  env: string;
  summary: AdminAccountSummary;
}

/** push: source = this env, destination = the peer; pull: the reverse. */
export interface AdminCopyPreview {
  direction: AccountCopyDirection;
  source: AdminCopyPreviewSide;
  destination: AdminCopyPreviewSide;
}

export interface LinkedConcept {
  id: string;
  concept_name: string;
  mastery_tier: 'mastered' | 'learning' | 'struggling' | 'unexplored' | 'subject_root';
  mastery_score: number;
  course_id: string | null;
}

export interface Note {
  id: string;
  user_id: string;
  course_id: string;
  title: string;
  body: string;
  tags: string[];
  last_summary: string | null;
  last_summary_at: string | null;
  created_at: string;
  updated_at: string;
  /** Who wrote it: the app, or Claude through the MCP.
   *  Optional until every backend sends it; absent reads as "app". */
  source?: 'app' | 'mcp';
  /** A note Claude saved asks for review (`pending`) until it is kept. */
  review_state?: 'pending' | 'kept' | null;
}

// ── Admin analytics (#121) ───────────────────────────────────────────────────
// Mirrors backend/routes/admin_analytics.py's response models (issue #120 plus
// the #121 bucket/series addition). Distinct names from the legacy
// AnalyticsOverview family above, which belongs to /admin/analytics/overview.
// `range` uses the wire key "from" (the backend serializes its `from_` field
// with an alias); `series` is present only when the request set `bucket=day`
// and is sparse — days with no rows are omitted, the client zero-fills.

export type LlmCostGroupBy = 'user' | 'feature' | 'model';
export type AnalyticsBucket = 'day';

export interface AnalyticsRange {
  from: string;
  to: string;
}

export interface UsageDayPoint {
  date: string; // YYYY-MM-DD, UTC
  count: number;
}

export interface CostDayPoint {
  date: string; // YYYY-MM-DD, UTC
  calls: number;
  total_tokens: number;
  cost_usd: number;
}

export interface EventTypeCount {
  event_type: string;
  count: number;
}

export interface UsageSummaryData {
  range: AnalyticsRange;
  total_events: number;
  distinct_active_users: number;
  by_event_type: EventTypeCount[];
  truncated: boolean;
  series: UsageDayPoint[] | null;
}

export interface UserUsageRow {
  user_id: string;
  event_count: number;
  by_category: Record<string, number>;
  llm_cost_usd: number;
  total_tokens: number;
}

export interface UsageByUserData {
  range: AnalyticsRange;
  total_users: number;
  limit: number;
  offset: number;
  users: UserUsageRow[];
  truncated: boolean;
}

export interface LlmCostRow {
  key: string;
  calls: number;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  cost_usd: number;
}

export interface LlmCostTotals {
  calls: number;
  prompt_tokens: number;
  completion_tokens: number;
  total_tokens: number;
  cost_usd: number;
}

export interface LlmCostData {
  range: AnalyticsRange;
  group_by: LlmCostGroupBy;
  rows: LlmCostRow[];
  totals: LlmCostTotals;
  truncated: boolean;
  series: CostDayPoint[] | null;
}

export interface ErrorEventRow {
  created_at: string | null;
  event_type: string;
  request_id: string | null;
  user_id: string | null;
  path: string | null;
  method: string | null;
  status_code: number | null;
  duration_ms: number | null;
}

// The learning-loop KPI report (GET /api/admin/analytics/learning-loop) lives
// in its own module; re-exported so callers keep importing it from here.
export type * from "./learningLoopKpiTypes";

export interface ErrorsPageData {
  range: AnalyticsRange;
  total: number;
  limit: number;
  offset: number;
  errors: ErrorEventRow[];
  // Refers to the bucket series' scan (the feed itself is paginated).
  truncated: boolean;
  series: UsageDayPoint[] | null;
}

// ── Public rooms (#405) ──────────────────────────────────────────────────────
// The invite-less discovery payload; deliberately carries NO invite_code.
export interface PublicRoom {
  id: string;
  name: string;
  topic: string | null;
  course: string | null;
  owner_id: string;
  created_by: string;
  created_at: string | null;
  updated_at: string | null;
  is_public: true;
  member_count: number;
}

// ── Gamification (XP / achievements / growth) ────────────────────────────────

export interface GrowthStage {
  slug: string;
  name: string;
  blurb: string;
}

export interface GamificationMe {
  level: number;
  next_level: number;
  stage: GrowthStage;
  total_xp: number;
  xp_into_level: number;
  xp_for_level: number;
  level_pct: number;
  streak: number;
  longest_streak: number;
  daily_goal_xp: number;
  today_xp: number;
  earned_count: number;
  total_count: number;
}

export interface LeaderboardRow {
  rank: number;
  user_id: string;
  name: string;
  level: number;
  stage: string;
  total_xp: number;
  week_xp: number;
  streak: number;
  is_you: boolean;
}

export interface ActivityData {
  week: { day: string; date: string; xp: number }[];
  trend: { label: string; xp: number }[];
  daily_goal_xp: number;
  tiles: {
    week_total: number;
    daily_avg: number;
    best_day: number;
    best_day_label: string;
    streak: number;
  };
}

export interface Friend {
  user_id: string;
  name: string;
  level: number;
  total_xp: number;
}
