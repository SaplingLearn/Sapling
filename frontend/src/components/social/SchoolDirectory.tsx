"use client";

/**
 * Social → Directory: the students at the viewer's school (GET
 * /api/social/students), searchable by name and course. A student whose
 * school Sapling doesn't list has no one here yet: they see why, and that
 * rooms and invite links still work (UnlistedSchoolNote).
 */
import React from "react";
import Link from "next/link";
import { Avatar } from "../Avatar";
import { SearchField } from "@/components/ui";
import { useUser } from "@/context/UserContext";
import { getStudents, type StudentRow } from "@/lib/api";
import { useUnlistedSchool } from "@/lib/useOwnSchoolName";
import { cn } from "@/lib/cn";
import { UnlistedSchoolNote } from "./UnlistedSchoolNote";

export function SchoolDirectory() {
  const { userId } = useUser();
  const [students, setStudents] = React.useState<StudentRow[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [q, setQ] = React.useState("");
  const unlisted = useUnlistedSchool(userId);

  React.useEffect(() => {
    getStudents().then(r => setStudents(r.students || [])).catch(console.error).finally(() => setLoading(false));
  }, []);

  const filtered = React.useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return students;
    return students.filter(s =>
      s.name.toLowerCase().includes(t) ||
      s.courses.some(c => c.toLowerCase().includes(t))
    );
  }, [q, students]);

  return (
    <div className="flex-1 overflow-y-auto py-6 px-8">
      <div className="max-w-245 my-0 mx-auto">
        <div className="flex justify-between items-center mb-4">
          <div>
            <div className="label-micro">Directory</div>
            <div className="h-serif text-2xl">Students at your school</div>
          </div>
          <SearchField testid="social-directory-search" size="sm" value={q} onChange={setQ} label="Search students"
            placeholder="Search by name, course, concept" className="flex-none w-65" />
        </div>
        {loading ? (
          <div className="text-text-muted text-md">Loading directory…</div>
        ) : unlisted && !students.some(s => s.user_id !== userId) ? (
          // A school Sapling doesn't list: nobody else is here, and an empty
          // list would read as broken.
          <UnlistedSchoolNote testid="social-directory-unlisted-school" />
        ) : (
          // Roster list replaces the previous 280px card grid —
          // directories of people should scan like a class roster,
          // not a stock-photo team page.
          <div className="flex flex-col">
            {filtered.map((s, i) => (
              <Link
                key={s.user_id}
                href={`/profile/${encodeURIComponent(s.user_id)}`}
                className={cn("py-3.5 px-1 flex gap-3.5 items-center no-underline text-inherit [transition:background_var(--dur-fast)_var(--ease)]", i === 0 ? "border-t-0" : "border-t border-t-border")}
              >
                <Avatar name={s.name} size={40} />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="h-serif text-base font-medium">{s.name}</span>
                    {s.user_id === userId && <span className="chip chip--accent">You</span>}
                  </div>
                  {s.courses.length > 0 && (
                    <div className="text-xs text-text-muted mt-0.5">
                      {s.courses.slice(0, 3).join(" · ")}
                    </div>
                  )}
                  <div className="text-2xs text-text-muted mt-1.5">
                    {s.streak}d streak
                  </div>
                </div>
              </Link>
            ))}
            {filtered.length === 0 && (
              <div className="text-text-muted text-md">No matches.</div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
