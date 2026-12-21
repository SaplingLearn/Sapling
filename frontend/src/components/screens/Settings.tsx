"use client";
import { Button } from "@/components/ui/Button";
import { PanelModal } from "@/components/ui/PanelModal";
import { Toggle } from "@/components/ui/Toggle";
import React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { TopBar } from "../TopBar";
import { FullHeightScreen } from "../FullHeightScreen";
import { Icon } from "../Icon";
import { Avatar } from "../Avatar";
import { ProfileView } from "../ProfileView";
import { SettingsSkeleton } from "./SettingsSkeleton";
import { useToast } from "../ToastProvider";
import { SettingsNav, isSettingsTab, type SettingsTab } from "../settings/SettingsNav";
import { SettingSwitch } from "../settings/SettingSwitch";
import { AnalyticsPreference } from "../settings/AnalyticsPreference";
import { CosmeticsManager } from "../settings/CosmeticsManager";
import { DeleteAccountDialog } from "../settings/DeleteAccountDialog";
import { QuizV2PrefsSection } from "./QuizV2PrefsSection";
import { AiPlanSection } from "../settings/AiPlanSection";
import { SectionHeader } from "../settings/SectionHeader";
import { SchoolField } from "../settings/SchoolField";
import { DeveloperReseedCard } from "../settings/DeveloperReseedCard";
import { NO_LISTED_SCHOOL_ERROR, visibilityHelp, visibilityOptions } from "../settings/visibility";
import { useListedSchool } from "@/lib/useOwnSchoolName";
import { useUser } from "@/context/UserContext";
import { useFlag } from "@/context/FlagsContext";
import { showGettingStartedAgain } from "../dashboard/GettingStarted";
import {
  updateSettings,
  deleteAccount,
  updateProfile,
  checkUsername,
  fetchPublicProfile,
  uploadAvatar,
  exportData,
} from "@/lib/api";
import type { UserSettings, UserProfile } from "@/lib/types";
import { useLayoutPref, type LayoutPref } from "@/lib/useLayoutPref";
import { useLatestRequest } from "@/lib/useLatestRequest";
import { readAccountSettings } from "@/lib/accountSettings";
import { chooseAnalytics } from "@/lib/analytics";
import {
  usernameBorderColor,
  usernameMessageColor,
  usernameMessageText,
  type UsernameState,
} from "./settingsUsername";
import { errorCodeOf, humanizeError } from "@/lib/errorMessage";
import { sentenceCase } from "@/lib/sentenceCase";
import { cn } from "@/lib/cn";

export function Settings() {
  const toast = useToast();
  const { userId, userName, avatarUrl, userReady, signOut, setAvatarUrl, refreshProfile } = useUser();
  const [tab, setTab] = React.useState<SettingsTab>("profile");
  // The open section lives in the address (`/settings?tab=data`). The section
  // list on /settings/connections links back here this way, and it is what
  // keeps you on Preferences when changing Layout swaps the shell around this
  // screen and mounts it afresh.
  React.useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get("tab");
    if (isSettingsTab(wanted)) setTab(wanted);
  }, []);
  const selectTab = (next: SettingsTab) => {
    setTab(next);
    window.history.replaceState(null, "", next === "profile" ? "/settings" : `/settings?tab=${next}`);
  };
  const [settings, setSettings] = React.useState<UserSettings | null>(null);
  // "Only people at your school" needs a course from a school Sapling lists
  // (not a typed name): known to be missing = not offered.
  const noListedSchool = useListedSchool(userId) === false;
  const [layoutPref, setLayoutPref] = useLayoutPref();
  // Per-field in-flight saves (#769): a count per settings key, so the
  // "saving…" chip stays up until the LAST overlapping save settles (one
  // shared boolean was cleared by whichever finished first) and a field's own
  // control can tell its save is still running.
  const [savingFields, setSavingFields] = React.useState<Record<string, number>>({});
  const saving = Object.keys(savingFields).length > 0;
  const trackSaving = React.useCallback((keys: string[], delta: 1 | -1) => {
    setSavingFields(prev => {
      const next = { ...prev };
      for (const k of keys) {
        const n = (next[k] ?? 0) + delta;
        if (n > 0) next[k] = n;
        else delete next[k];
      }
      return next;
    });
  }, []);
  // Rollback bookkeeping for patch() (#769). `confirmed` = the last value the
  // server accepted per key; `fieldSeq` = the latest save per key, so only
  // the newest save to a field may roll it back.
  const confirmedRef = React.useRef<Partial<UserSettings>>({});
  const fieldSeq = React.useRef<Record<string, number>>({});
  const usernameReq = useLatestRequest();
  const [previewOpen, setPreviewOpen] = React.useState(false);
  const [preview, setPreview] = React.useState<UserProfile | null>(null);
  const [usernameDraft, setUsernameDraft] = React.useState<string>("");
  // The typed school (school_name) and the one the profile shows from courses.
  // `editable`: the student named their own school at onboarding ("My school
  // isn't listed"); only they get the field (a BU student typing "Boston
  // University" would lose the catalog). Set at load and kept for the visit,
  // so clearing it here does not pull the field away mid-edit.
  const [school, setSchool] = React.useState<{ typed: string | null; fromCourses: string | null; editable: boolean }>(
    { typed: null, fromCourses: null, editable: false },
  );
  const [usernameState, setUsernameState] = React.useState<UsernameState>({ status: "idle" });
  const usernameTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  React.useEffect(() => {
    if (!userReady || !userId) return;
    // The `/settings` payload can come back with the profile identity fields
    // (display name, username, bio, location, website) unset, which would
    // leave the Profile form blank and risk a save wiping the stored values.
    // Seed those fields from the public profile as a fallback so the inputs
    // reflect what's actually stored. The profile fetch is best-effort — a
    // failure there must not block settings from loading.
    // readAccountSettings shares one in-flight GET with the UserProvider's
    // analytics read and feeds `analytics_opt_out` to the analytics switch
    // below (lib/accountSettings.ts), so the form and the switch agree.
    Promise.all([
      readAccountSettings(userId),
      fetchPublicProfile(userId).catch(() => null),
    ])
      .then(([s, profile]) => {
        const seeded: UserSettings = {
          ...s,
          display_name: s.display_name || profile?.name || null,
          username: s.username || profile?.username || null,
          bio: s.bio || profile?.bio || null,
          location: s.location || profile?.location || null,
          website: s.website || profile?.website || null,
        };
        setSettings(seeded);
        const typed = profile?.school_name ?? null;
        setSchool({
          typed,
          fromCourses: profile?.school && profile.school !== typed ? profile.school : null,
          editable: !!typed,
        });
        confirmedRef.current = { ...seeded };
        setUsernameDraft(seeded.username || "");
        if (seeded.accent_color) {
          document.documentElement.style.setProperty("--accent", seeded.accent_color);
        }
      })
      .catch((e) => console.error("settings load", e));
  }, [userReady, userId]);

  // Optimistic, with rollback (#769): the control flips at once; if the save
  // fails, each field this save still owns (no newer save to it since) goes
  // back to the last value the server accepted, and the student is told.
  const patch = async (updates: Partial<UserSettings>) => {
    if (!userId || !settings) return;
    const keys = Object.keys(updates) as (keyof UserSettings)[];
    const mySeq: Record<string, number> = {};
    for (const k of keys) mySeq[k] = fieldSeq.current[k] = (fieldSeq.current[k] ?? 0) + 1;
    setSettings(prev => (prev ? { ...prev, ...updates } : prev));
    trackSaving(keys, 1);
    try {
      await updateSettings(userId, updates);
      Object.assign(confirmedRef.current, updates);
    } catch (err) {
      console.error("settings save", err);
      const owned = keys.filter(k => fieldSeq.current[k] === mySeq[k]);
      if (owned.length > 0) {
        const revert: Partial<UserSettings> = {};
        for (const k of owned) Object.assign(revert, { [k]: confirmedRef.current[k] });
        setSettings(prev => (prev ? { ...prev, ...revert } : prev));
        if ("accent_color" in revert) {
          // The accent is painted straight onto :root at pick time.
          if (revert.accent_color) document.documentElement.style.setProperty("--accent", revert.accent_color);
          else document.documentElement.style.removeProperty("--accent");
        }
        toast.error(errorCodeOf(err) === "no_listed_school"
          ? NO_LISTED_SCHOOL_ERROR
          : "Couldn't save that setting, so it's been changed back. Please try again.");
      }
    } finally {
      trackSaving(keys, -1);
    }
  };

  // Product analytics. The account flag is the single source of truth, for
  // this browser's pageviews and the backend's PostHog mirror alike, so it
  // is saved whether or not this browser sends anything. Opting out stops
  // capture here at once, then saves; opting in saves FIRST and only then
  // starts capture. The switch is disabled while a save is in flight, so
  // toggles cannot overlap (chooseAnalytics also refuses).
  const [analyticsSaving, setAnalyticsSaving] = React.useState(false);
  const setAnalyticsPreference = async (enabled: boolean) => {
    if (!userId || analyticsSaving) return;
    setAnalyticsSaving(true);
    try {
      const result = await chooseAnalytics(userId, enabled, (optOut) =>
        updateSettings(userId, { analytics_opt_out: optOut }),
      );
      if (result === "failed") {
        toast.error(
          enabled
            ? "Couldn't turn product analytics back on. Please try again."
            : "Couldn't save that to your account, so it's off in this browser for this visit only — retry from Settings → Data.",
        );
      }
    } finally {
      setAnalyticsSaving(false);
    }
  };

  const avatarFileRef = React.useRef<HTMLInputElement | null>(null);
  const [uploadingAvatar, setUploadingAvatar] = React.useState(false);

  const handleAvatarFile = async (file: File | null) => {
    if (!file || !userId) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Pick an image file (PNG or JPG).");
      if (avatarFileRef.current) avatarFileRef.current.value = "";
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error(`That file is ${(file.size / 1024 / 1024).toFixed(1)} MB — max is 5 MB.`);
      if (avatarFileRef.current) avatarFileRef.current.value = "";
      return;
    }

    // Optimistic UI: paint the picked image immediately via a local
    // blob URL so the user sees their face in the avatar circle the
    // instant they pick the file. The actual upload + Supabase
    // round-trip can take 1–3s on slow connections; without this,
    // there's a visible delay between "Avatar updated" toast and
    // the image appearing.
    //
    // We capture the previous URL up front so we can revert on
    // failure, and revoke the blob URL once we either swap to the
    // real Supabase URL or roll back, to free its memory.
    const previousAvatar = avatarUrl;
    const blobUrl = URL.createObjectURL(file);
    setAvatarUrl(blobUrl);
    setUploadingAvatar(true);
    try {
      const result = await uploadAvatar(userId, file);
      // Swap to the canonical Supabase URL with a cache-bust so
      // re-uploads on the same deterministic path actually refresh.
      // No need to call refreshProfile() — we already have the URL,
      // and skipping the extra /api/auth/me round-trip removes ~50–
      // 200ms of latency from the perceived flow.
      const sep = result.avatar_url.includes("?") ? "&" : "?";
      setAvatarUrl(`${result.avatar_url}${sep}v=${Date.now()}`);
      toast.success("Avatar updated");
    } catch (err) {
      // Revert to whatever the user had before so the optimistic
      // paint doesn't leave a ghost of a file that never landed.
      setAvatarUrl(previousAvatar);
      toast.error(humanizeError(err, "Couldn't upload that image. Try again."));
    } finally {
      // Always free the blob URL — whether we swapped to the
      // server URL or reverted, the blob is no longer referenced.
      URL.revokeObjectURL(blobUrl);
      setUploadingAvatar(false);
      if (avatarFileRef.current) avatarFileRef.current.value = "";
    }
  };

  // The display name most recently sent to the server, saved or still saving.
  const nameSentRef = React.useRef<string | null>(null);

  const patchProfile = async (updates: { username?: string; display_name?: string; bio?: string; location?: string; website?: string }) => {
    if (!userId || !settings) return;
    const keys = Object.keys(updates);
    trackSaving(keys, 1);
    try {
      await updateProfile(userId, updates);
      setSettings(prev => prev ? { ...prev, ...updates } : prev);
      Object.assign(confirmedRef.current, updates);
      // The name is shown outside this page too (the nav, the avatar's initial).
      if (updates.display_name) void refreshProfile();
    } catch (err) {
      // A name that did not save is no longer the one to go back to.
      if (updates.display_name && nameSentRef.current === updates.display_name) nameSentRef.current = null;
      toast.error(humanizeError(err, "Couldn't save your settings. Try again."));
    } finally {
      trackSaving(keys, -1);
    }
  };

  React.useEffect(() => {
    if (usernameTimer.current) clearTimeout(usernameTimer.current);
    const next = usernameDraft.trim().toLowerCase();
    if (!next || next === (settings?.username || "")) {
      usernameReq.cancel();
      setUsernameState({ status: "idle" });
      return;
    }
    setUsernameState({ status: "checking" });
    // Clearing the debounce timer doesn't stop a check already in flight: a
    // late reply for an older draft used to mark THIS draft available (#769).
    const run = usernameReq.begin();
    usernameTimer.current = setTimeout(async () => {
      try {
        const r = await checkUsername(next, userId || undefined);
        if (!run.isCurrent()) return;
        if (r.available) setUsernameState({ status: "available", message: "Available", checked: next });
        else if (r.reason === "invalid") setUsernameState({ status: "invalid", message: "3–24 chars, lowercase letters, digits, or _", checked: next });
        else setUsernameState({ status: "taken", message: "Already taken", checked: next });
      } catch {
        if (run.isCurrent()) setUsernameState({ status: "idle" });
      }
    }, 400);
    return () => {
      if (usernameTimer.current) clearTimeout(usernameTimer.current);
      usernameReq.cancel();
    };
  }, [usernameDraft, settings?.username, userId, usernameReq]);

  const openPreview = async () => {
    if (!userId) return;
    try {
      const p = await fetchPublicProfile(userId);
      setPreview(p);
      setPreviewOpen(true);
    } catch (err) {
      toast.error(humanizeError(err, "Couldn't load that preview."));
    }
  };

  const [deleteOpen, setDeleteOpen] = React.useState(false);
  const handleDelete = async (word: string) => {
    if (!userId) return;
    try {
      await deleteAccount(userId, word);
      await signOut();
      window.location.href = "/";
    } catch (err) {
      toast.error(humanizeError(err, "Couldn't delete your account. Try again."));
    }
  };

  const handleSignOut = async () => {
    await signOut();
    window.location.href = "/";
  };

  const handleExport = async () => {
    if (!userId) return;
    try {
      const data = await exportData(userId);
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `sapling-export.json`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success("Data exported.");
    } catch (err) {
      toast.error(humanizeError(err, "Couldn't export your data. Try again."));
    }
  };

  return (
    <FullHeightScreen>
      <TopBar
        title="Settings"
        actions={
          <span className="text-sm text-text-muted" role="status" data-testid="settings-save-status">
            {saving ? "Saving…" : "Changes save automatically"}
          </span>
        }
      />
      {/* Fills whatever `<main>` leaves below TopBar. `minHeight: 0` lets this
          shrink past its content so the pane below scrolls internally rather
          than pushing the screen taller than `<main>`. The section list is on
          the left; on a phone it becomes a scrolling row above the form. */}
      <div className="flex flex-col md:flex-row flex-1 min-h-0">
        <SettingsNav active={tab} onSelect={selectTab} onSignOut={handleSignOut} />
        <div className="flex-1 min-w-0 py-6 px-5 md:px-8 overflow-y-auto">
          {!settings && !OWN_DATA_TABS.has(tab) && <SettingsSkeleton />}
          {tab === "profile" && settings && (
            <div className="max-w-150">
              <SectionHeader
                title="Profile"
                lead="What classmates see when they open your profile."
                action={
                  <button type="button" className="btn btn--sm" onClick={openPreview} disabled={!userId}>
                    Preview profile
                  </button>
                }
              />
              <div className="flex gap-4.5 items-center mb-5">
                <Avatar name={userName || "?"} size={72} img={avatarUrl || undefined} />
                <div className="flex flex-col items-start gap-1.5">
                  <input
                    ref={avatarFileRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={e => handleAvatarFile(e.target.files?.[0] ?? null)}
                  />
                  <button type="button" className="btn btn--sm" onClick={() => avatarFileRef.current?.click()} disabled={uploadingAvatar}>
                    <Icon name="pencil" size={12} /> {uploadingAvatar ? "Uploading…" : "Change avatar"}
                  </button>
                  <div className="text-sm text-text-muted">PNG or JPG, up to 5 MB.</div>
                </div>
              </div>
              <div className="settings-field-row">
                <label className="label-micro" htmlFor="settings-username">Username</label>
                <div>
                  <div className="relative">
                    <span className="absolute left-2.5 top-[9px] text-md text-text-muted">@</span>
                    <input
                      id="settings-username"
                      value={usernameDraft}
                      onChange={e => setUsernameDraft(e.target.value)}
                      onBlur={async () => {
                        const v = usernameDraft.trim().toLowerCase();
                        // Save only the draft that was actually verified (#769).
                        if (
                          v && v !== (settings.username || "")
                          && usernameState.status === "available" && usernameState.checked === v
                        ) {
                          await patchProfile({ username: v });
                        } else if (!v && settings.username) {
                          setUsernameDraft(settings.username || "");
                        }
                      }}
                      placeholder="your-handle"
                      autoComplete="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      className="pt-2 pr-3 pb-2 pl-6.5 bg-bg-input border border-solid rounded-sm text-md w-full" style={{ borderColor: usernameBorderColor(usernameState.status) }}
                    />
                  </div>
                  {usernameState.message && (
                    <div className="text-xs mt-1" style={{ color: usernameMessageColor(usernameState.status) }}>
                      {usernameMessageText(usernameState)}
                    </div>
                  )}
                </div>
              </div>

              {(
                [
                  ["Display name", "display_name"],
                  ["Bio", "bio"],
                  ["Location", "location"],
                  ["Website", "website"],
                ] as const
              ).map(([label, key]) => {
                const field = {
                  id: `settings-${key}`,
                  defaultValue: settings[key] ?? "",
                  onBlur: (e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) => {
                    const v = e.target.value.trim();
                    if (v === (settings[key] ?? "")) return;
                    // A name is required: an emptied field goes back to the name
                    // last sent, which may still be saving (the saved one would be
                    // stale once that save lands, and this field is uncontrolled).
                    if (key === "display_name" && !v) {
                      e.target.value = nameSentRef.current ?? settings.display_name ?? "";
                      return;
                    }
                    if (key === "display_name") nameSentRef.current = v;
                    // "" is sent as it is: that is how a bio, location or website is cleared.
                    patchProfile({ [key]: v });
                  },
                };
                return (
                  <div key={key} className="settings-field-row">
                    <label className="label-micro" htmlFor={field.id}>{label}</label>
                    {key === "bio" ? (
                      <textarea {...field} rows={3} className={cn(FIELD, "resize-y leading-normal")} />
                    ) : (
                      <input {...field} maxLength={key === "display_name" ? DISPLAY_NAME_MAX : undefined} className={FIELD} />
                    )}
                  </div>
                );
              })}

              <SchoolField
                userId={userId}
                editable={school.editable}
                initial={school.typed}
                fromCourses={school.fromCourses}
                className={FIELD}
                onSaving={delta => trackSaving(["school_name"], delta)}
                onSaved={typed => setSchool(prev => ({ ...prev, typed }))}
              />

              {/* A phone shows the section list as a scrolling row, where a
                  Sign out at its end would be easy to miss. */}
              <div className="md:hidden mt-6 pt-5 border-t border-t-border">
                <button type="button" className="btn" onClick={handleSignOut}>
                  <Icon name="logout" size={12} /> Sign out
                </button>
              </div>
            </div>
          )}

          {tab === "cosmetics" && userId && (
            <CosmeticsManager userId={userId} />
          )}

          {tab === "preferences" && settings && (
            <div className="max-w-150">
              <SectionHeader title="Preferences" lead="How Sapling looks, and who can find you." />
              <SettingRow id="settings-layout-label" label="Layout" help="Small screens always use the top bar." first>
                <Toggle
                  size="sm"
                  labelledBy="settings-layout-label"
                  testid="settings-layout"
                  value={layoutPref}
                  onChange={(v) => setLayoutPref(v as LayoutPref)}
                  options={[
                    { value: "sidebar", label: "Sidebar" },
                    { value: "topnav", label: "Top bar" },
                  ]}
                />
              </SettingRow>
              <SettingRow id="settings-font-size-label" label="Text size">
                <Toggle
                  size="sm"
                  labelledBy="settings-font-size-label"
                  testid="settings-font-size"
                  value={settings.font_size ?? "medium"}
                  onChange={(v) => patch({ font_size: v })}
                  options={FONT_SIZES.map(o => ({ value: o, label: sentenceCase(o) }))}
                />
              </SettingRow>
              <SettingRow id="settings-accent-label" label="Accent color" help="Used for highlights and selected items.">
                <div className="flex items-center gap-2">
                  {ACCENT_SWATCHES.map(c => {
                    const active = (settings.accent_color ?? DEFAULT_ACCENT) === c;
                    return (
                      <button
                        key={c}
                        type="button"
                        onClick={() => {
                          document.documentElement.style.setProperty("--accent", c);
                          patch({ accent_color: c });
                        }}
                        aria-label={`Accent ${c}`}
                        aria-pressed={active}
                        className={cn("w-6 h-6 rounded-[50%] cursor-pointer p-0 [transition:transform_var(--dur)_var(--ease)]", active ? "border-2 border-text outline-2 outline-offset-2" : "border-2 border-transparent outline-none")} style={{ background: c, outlineColor: c }}
                      />
                    );
                  })}
                  <label
                    className="relative w-6 h-6 rounded-[50%] [background:conic-gradient(from_0deg,_#ff6b6b,_#f9d423,_#6bcf7f,_#4dabf7,_#b197fc,_#ff6b6b)] cursor-pointer border-2 border-transparent"
                    title="Custom color"
                  >
                    <input
                      type="color"
                      aria-label="Custom accent color"
                      value={settings.accent_color ?? DEFAULT_ACCENT}
                      onChange={e => {
                        document.documentElement.style.setProperty("--accent", e.target.value);
                        patch({ accent_color: e.target.value });
                      }}
                      className="absolute inset-0 opacity-0 cursor-pointer"
                    />
                  </label>
                </div>
              </SettingRow>
              <SettingRow
                id="settings-visibility-label"
                label="Profile visibility"
                help={visibilityHelp(settings.profile_visibility, noListedSchool)}
              >
                <Toggle
                  size="sm"
                  labelledBy="settings-visibility-label"
                  testid="settings-visibility"
                  value={settings.profile_visibility ?? "public"}
                  onChange={(v) => patch({ profile_visibility: v })}
                  options={visibilityOptions(noListedSchool, settings.profile_visibility).map(o => ({ value: o, label: sentenceCase(o) }))}
                />
              </SettingRow>
              <GettingStartedSetting />
              {/* Quiz defaults (hidden under hide_quiz): its own titled block. */}
              <QuizV2PrefsSection />
            </div>
          )}

          {tab === "notifications" && settings && (
            <div className="max-w-150">
              <SectionHeader title="Notifications" lead="Where Sapling can reach you." />
              {NOTIFICATION_ROWS.map(([label, key, help], i) => (
                <SettingRow key={key} id={`settings-toggle-${key}-label`} label={label} help={help} first={i === 0}>
                  <SettingSwitch
                    on={Boolean(settings[key])}
                    onChange={(v) => patch({ [key]: v } as Partial<UserSettings>)}
                    disabled={Boolean(savingFields[key])}
                    ariaLabelledBy={`settings-toggle-${key}-label`}
                    testId={`settings-toggle-${key}`}
                  />
                </SettingRow>
              ))}
            </div>
          )}

          {tab === "plan" && userId && <AiPlanSection userId={userId} />}

          {tab === "data" && (
            <div className="max-w-150">
              <SectionHeader title="Your data" lead="Take a copy, choose what you share, or close your account." />
              <SettingRow
                id="settings-export-label"
                label="Export your data"
                help="A JSON file of your sessions, notes and knowledge graph."
                first
              >
                <button type="button" className="btn btn--sm" onClick={handleExport}>
                  Export
                </button>
              </SettingRow>

              <AnalyticsPreference
                onChange={(enabled) => void setAnalyticsPreference(enabled)}
                onRetry={() => void setAnalyticsPreference(false)}
                onReload={() => {
                  // Feeds the switch through lib/accountSettings.ts; a failure
                  // shows as `unreadable` again, with this button.
                  if (userId) readAccountSettings(userId).catch(() => {});
                }}
                saving={analyticsSaving}
              />

              <DeveloperReseedCard />

              <div className="mt-7 pt-6 border-t border-t-border">
                <h3 className="text-md font-semibold m-0 mb-1">Delete account</h3>
                <div className="text-sm text-text-dim mb-3">
                  Your account is hidden and you are signed out right away, and your Google and
                  Gradescope connections are removed. Your personal data is permanently erased
                  30 days later. Records without your content (AI usage and cost, usage
                  telemetry) are kept; see section 5 of the{" "}
                  <Link href="/privacy" className="text-accent underline">
                    Privacy Policy
                  </Link>
                  .
                </div>
                <button type="button" className="btn btn--sm btn--danger" data-testid="settings-delete-open" onClick={() => setDeleteOpen(true)}>
                  Delete my account…
                </button>
              </div>
            </div>
          )}
        </div>
      </div>

      {previewOpen && preview && (
        <PreviewModal profile={preview} onClose={() => setPreviewOpen(false)} />
      )}
      <DeleteAccountDialog open={deleteOpen} onCancel={() => setDeleteOpen(false)} onConfirm={handleDelete} />
    </FullHeightScreen>
  );
}

const FIELD = "py-2 px-3 bg-bg-input border border-border rounded-sm text-md w-full";
// The accent colours a student can pick; the first is the default.
const ACCENT_SWATCHES = ["#2b5221", "#2b8c96", "#e8a33a", "#8a63d2", "#dc2626"] as const;
const DEFAULT_ACCENT = ACCENT_SWATCHES[0];
// The server's bound on a name (backend `DISPLAY_NAME_MAX`).
const DISPLAY_NAME_MAX = 161;
const FONT_SIZES = ["small", "medium", "large"] as const;

/** The tabs that load their own data, not the settings row: no page
 *  skeleton while that row loads. */
const OWN_DATA_TABS: ReadonlySet<SettingsTab> = new Set<SettingsTab>(["cosmetics", "plan"]);

const NOTIFICATION_ROWS = [
  ["Email", "notification_email", "Sent to the address you sign in with."],
  ["Push", "notification_push", "On this device, even when Sapling is closed."],
  ["In-app", "notification_in_app", "Shown inside Sapling while you use it."],
  ["Show when I'm active", "activity_status_visible", "Other people can see that you are on Sapling right now."],
] as const;

/**
 * One setting: its name and a line of help on the left, its control on the
 * right. `id` lands on the name, so the control can be labelled by it alone
 * (the help line is not part of the control's name).
 */
function SettingRow({
  id,
  label,
  help,
  first = false,
  children,
}: {
  id: string;
  label: string;
  help?: string;
  first?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("flex justify-between items-center gap-x-5 gap-y-2.5 flex-wrap py-3.5", !first && "border-t border-t-border")}>
      <div className="flex-[1_1_200px] min-w-0">
        <div className="text-md font-medium" id={id}>{label}</div>
        {help && <div className="text-xs text-text-dim mt-0.5">{help}</div>}
      </div>
      {children}
    </div>
  );
}

/**
 * Preferences' last row (flag `guided_onboarding`): the dashboard's Getting
 * started card and its tours again, for a student who closed the card or
 * wants the walk-through back. Nothing is rendered with the flag off.
 */
function GettingStartedSetting() {
  const { userId } = useUser();
  const guided = useFlag("guided_onboarding") === "on";
  return guided && userId ? <GettingStartedRow userId={userId} /> : null;
}

function GettingStartedRow({ userId }: { userId: string }) {
  const router = useRouter();
  return (
    <SettingRow id="settings-getting-started-label" label="Getting started" help="Bring back the checklist and the page tours.">
      <Button
        size="sm"
        aria-describedby="settings-getting-started-label"
        data-testid="settings-getting-started-show"
        onClick={() => {
          // What this device remembers for this student: the card closed, the
          // steps celebrated, the Calendar seen, the pointer shown.
          showGettingStartedAgain(userId);
          router.push("/dashboard");
        }}
      >
        Show again
      </Button>
    </SettingRow>
  );
}

function PreviewModal({ profile, onClose }: { profile: UserProfile; onClose: () => void }) {
  return (
    <PanelModal label="Profile preview" onClose={onClose} maxWidth="max-w-230" maxHeight="max-h-[88vh]">
        <div className="p-5">
          <ProfileView profile={profile} embedded />
        </div>
    </PanelModal>
  );
}
