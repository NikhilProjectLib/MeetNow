import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  updateDoc,
  where,
  Timestamp,
} from "firebase/firestore";
import { ref, remove } from "firebase/database";
import { db, rtdb } from "./firebase";
import { ADMIN_UIDS } from "./admin";
import { sendNotification } from "./notification-service";

/** What can be reported. */
export type ReportTarget = "activity" | "message" | "user";

export const REPORT_REASONS = [
  { id: "spam", label: "Spam or scam" },
  { id: "abusive", label: "Abusive, hateful or harassing" },
  { id: "unsafe", label: "Unsafe or threatening behaviour" },
  { id: "inappropriate", label: "Sexual or inappropriate content" },
  { id: "fake", label: "Fake or misleading activity" },
  { id: "other", label: "Something else" },
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number]["id"];

export interface ReportInput {
  target: ReportTarget;
  reason: ReportReason;
  details?: string;
  /** The person being reported (owner of the activity / sender of the message / the user). */
  reportedUserId: string;
  reportedUserName: string;
  activityId?: string;
  activityName?: string;
  messageId?: string;
  messageText?: string;
}

export interface Report extends ReportInput {
  id: string;
  reporterId: string;
  reporterName: string;
  status: "open" | "resolved";
  createdAt: Date | null;
  resolution?: string;
}

/** Store a report and alert the moderators in their notification bell. */
export async function submitReport(input: ReportInput, reporter: { id: string; name: string }): Promise<void> {
  const clean: Record<string, unknown> = Object.fromEntries(Object.entries(input).filter(([, v]) => v !== undefined && v !== ""));
  if (typeof clean.details === "string") clean.details = (clean.details as string).slice(0, 1000);
  if (typeof clean.messageText === "string") clean.messageText = (clean.messageText as string).slice(0, 1000);
  await addDoc(collection(db, "reports"), {
    ...clean,
    reporterId: reporter.id,
    reporterName: reporter.name,
    status: "open",
    createdAt: serverTimestamp(),
  });
  const what = input.target === "activity" ? "an activity" : input.target === "message" ? "a chat message" : "a user";
  await Promise.all(
    ADMIN_UIDS.filter((id) => id !== reporter.id).map((adminId) =>
      sendNotification(adminId, {
        type: "report",
        title: "New report 🚩",
        message: `${reporter.name} reported ${what}${input.activityName ? ` in "${input.activityName}"` : ""}: ${
          REPORT_REASONS.find((r) => r.id === input.reason)?.label || input.reason
        }`,
        activityId: input.activityId || "",
        activityName: input.activityName || "",
      }).catch(() => {})
    )
  );
}

/* ---------------- Moderator actions (allowed by Firestore rules for admins only) ---------------- */

export async function listReports(status: "open" | "resolved" = "open"): Promise<Report[]> {
  const snap = await getDocs(query(collection(db, "reports"), where("status", "==", status), limit(200)));
  return snap.docs
    .map((d) => {
      const data = d.data();
      return {
        ...(data as Omit<Report, "id" | "createdAt">),
        id: d.id,
        createdAt: data.createdAt instanceof Timestamp ? data.createdAt.toDate() : null,
      };
    })
    .sort((a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0));
}

export async function resolveReport(reportId: string, resolution: string): Promise<void> {
  await updateDoc(doc(db, "reports", reportId), { status: "resolved", resolution, resolvedAt: serverTimestamp() });
}

export async function moderatorDeleteActivity(activityId: string): Promise<void> {
  await deleteDoc(doc(db, "activities", activityId));
  await remove(ref(rtdb, `chats/${activityId}`)).catch(() => {});
}

export async function moderatorDeleteMessage(activityId: string, messageId: string): Promise<void> {
  await remove(ref(rtdb, `chats/${activityId}/messages/${messageId}`));
}

/* ---------------- Blocking ---------------- */

export interface BlockedUser {
  id: string;
  name: string;
}

/** Block a user: their messages and activities are hidden for you. Stored on your own profile. */
export async function blockUser(myUid: string, current: BlockedUser[], target: BlockedUser): Promise<BlockedUser[]> {
  if (target.id === myUid || current.some((b) => b.id === target.id)) return current;
  const next = [...current, { id: target.id, name: target.name.slice(0, 80) }];
  await updateDoc(doc(db, "users", myUid), { blockedUsers: next });
  return next;
}

export async function unblockUser(myUid: string, current: BlockedUser[], targetId: string): Promise<BlockedUser[]> {
  const next = current.filter((b) => b.id !== targetId);
  await updateDoc(doc(db, "users", myUid), { blockedUsers: next });
  return next;
}
