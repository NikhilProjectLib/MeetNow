"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Flag, Loader2, MessageSquare, Trash2, Check, User, CalendarDays } from "lucide-react";
import { toast } from "sonner";
import { useCurrentUser } from "@/hooks/use-current-user";
import { isAdminUid } from "@/lib/admin";
import {
  listReports,
  moderatorDeleteActivity,
  moderatorDeleteMessage,
  resolveReport,
  REPORT_REASONS,
  type Report,
} from "@/lib/moderation-service";

/** Moderator inbox: review reports and act on them. Admin-only (also enforced by Firestore rules). */
export default function AdminReportsPage() {
  const currentUser = useCurrentUser();
  const admin = isAdminUid(currentUser?.id);
  const [tab, setTab] = useState<"open" | "resolved">("open");
  const [reports, setReports] = useState<Report[] | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      setReports(await listReports(tab));
    } catch {
      setReports([]);
      setError("Could not load reports. Check that the Firestore rules from firestore.rules are published.");
    }
  }, [tab]);

  useEffect(() => {
    if (!admin) return;
    let cancelled = false;
    listReports(tab)
      .then((r) => { if (!cancelled) { setError(""); setReports(r); } })
      .catch(() => { if (!cancelled) { setReports([]); setError("Could not load reports. Check that the Firestore rules from firestore.rules are published."); } });
    return () => { cancelled = true; };
  }, [admin, tab]);

  if (!admin) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[50vh] gap-3 px-6 text-center">
        <p className="text-lg font-bold text-[#000000] dark:text-[#FFFFFF]">Not authorized</p>
        <p className="text-sm text-[#6B6B6B]">This page is only for Meelo moderators.</p>
        <Link href="/" className="uber-btn inline-flex"><ArrowLeft className="h-4 w-4" /> Back to Home</Link>
      </div>
    );
  }

  const act = async (r: Report, action: "dismiss" | "delete-activity" | "delete-message") => {
    setBusyId(r.id);
    try {
      if (action === "delete-activity" && r.activityId) await moderatorDeleteActivity(r.activityId);
      if (action === "delete-message" && r.activityId && r.messageId) await moderatorDeleteMessage(r.activityId, r.messageId);
      await resolveReport(r.id, action === "dismiss" ? "dismissed" : action);
      toast.success(action === "dismiss" ? "Report dismissed" : "Content removed and report resolved");
      await load();
    } catch {
      toast.error("Action failed — check permissions/rules");
    } finally {
      setBusyId(null);
    }
  };

  const reasonLabel = (id: string) => REPORT_REASONS.find((r) => r.id === id)?.label || id;
  const TargetIcon = { activity: CalendarDays, message: MessageSquare, user: User };

  return (
    <div className="flex flex-col gap-6 px-6 lg:px-14 py-8 max-w-3xl mx-auto min-h-screen bg-[#FFFFFF] dark:bg-[#000000]">
      <div>
        <Link href="/profile" className="flex items-center gap-1 text-sm font-medium text-[#000000] dark:text-[#FFFFFF] hover:underline w-fit mb-4">
          <ArrowLeft className="h-4 w-4" /> Profile
        </Link>
        <h1 className="text-3xl font-black tracking-tight text-[#000000] dark:text-[#FFFFFF] flex items-center gap-2">
          <Flag className="h-6 w-6 text-[#E11900]" /> Reports
        </h1>
        <p className="text-sm text-[#6B6B6B] mt-1">Review within 24 hours. Remove content that breaks the community guidelines.</p>
      </div>

      <div className="flex gap-2">
        {(["open", "resolved"] as const).map((s) => (
          <button key={s} onClick={() => { setReports(null); setTab(s); }} className={`uber-chip ${tab === s ? "uber-chip-active" : ""}`}>
            {s === "open" ? "Open" : "Resolved"}
          </button>
        ))}
      </div>

      {error && <p className="text-sm text-[#E11900]">{error}</p>}
      {reports === null ? (
        <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-[#6B6B6B]" /></div>
      ) : reports.length === 0 ? (
        <p className="text-sm text-[#6B6B6B] py-10 text-center">{tab === "open" ? "No open reports 🎉" : "No resolved reports yet."}</p>
      ) : (
        <div className="flex flex-col gap-3">
          {reports.map((r) => {
            const Icon = TargetIcon[r.target] || Flag;
            return (
              <div key={r.id} className="p-4 rounded-2xl bg-[#F6F6F6] dark:bg-[#1A1A1A] flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-sm font-semibold text-[#000000] dark:text-[#FFFFFF]">
                    <Icon className="h-4 w-4" /> {r.target === "activity" ? "Activity" : r.target === "message" ? "Chat message" : "User"} · {reasonLabel(r.reason)}
                  </span>
                  <span className="text-xs text-[#6B6B6B]">{r.createdAt ? r.createdAt.toLocaleString() : ""}</span>
                </div>
                <p className="text-sm text-[#6B6B6B]">
                  Reported: <span className="font-medium text-[#000000] dark:text-[#FFFFFF]">{r.reportedUserName}</span>
                  {r.activityName && <> · in <Link href={`/activity/${r.activityId}`} className="underline">{r.activityName}</Link></>}
                  {" · "}by {r.reporterName}
                </p>
                {r.messageText && <p className="text-sm bg-[#FFFFFF] dark:bg-[#000000] rounded-lg px-3 py-2">&ldquo;{r.messageText}&rdquo;</p>}
                {r.details && <p className="text-sm text-[#000000] dark:text-[#FFFFFF]">Details: {r.details}</p>}
                {r.status === "resolved" && <p className="text-xs text-[#06C167]">Resolved: {r.resolution}</p>}
                {tab === "open" && (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {r.target === "message" && r.messageId && (
                      <button disabled={busyId === r.id} onClick={() => act(r, "delete-message")} className="flex items-center gap-1.5 px-3 py-2 rounded-full bg-[#E11900] text-white text-xs font-medium disabled:opacity-50">
                        <Trash2 className="h-3.5 w-3.5" /> Delete message
                      </button>
                    )}
                    {r.activityId && r.target !== "message" && (
                      <button disabled={busyId === r.id} onClick={() => act(r, "delete-activity")} className="flex items-center gap-1.5 px-3 py-2 rounded-full bg-[#E11900] text-white text-xs font-medium disabled:opacity-50">
                        <Trash2 className="h-3.5 w-3.5" /> Delete activity
                      </button>
                    )}
                    <button disabled={busyId === r.id} onClick={() => act(r, "dismiss")} className="flex items-center gap-1.5 px-3 py-2 rounded-full bg-[#E2E2E2] dark:bg-[#333333] text-xs font-medium text-[#000000] dark:text-[#FFFFFF] disabled:opacity-50">
                      <Check className="h-3.5 w-3.5" /> Dismiss
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
