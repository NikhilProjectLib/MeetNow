"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Flag, MoreHorizontal, ShieldOff, Ban, X, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useCurrentUser } from "@/hooks/use-current-user";
import { useUserProfileStore } from "@/stores/user-profile-store";
import { loginUrl } from "@/lib/auth-redirect";
import {
  blockUser,
  unblockUser,
  submitReport,
  REPORT_REASONS,
  type BlockedUser,
  type ReportInput,
  type ReportReason,
} from "@/lib/moderation-service";

/** The signed-in user's block list, with block/unblock actions. */
export function useBlocking() {
  const currentUser = useCurrentUser();
  const { profile, setProfile } = useUserProfileStore();
  const blocked: BlockedUser[] = profile?.blockedUsers || [];

  const block = async (target: BlockedUser) => {
    if (!currentUser || !profile) return false;
    try {
      const next = await blockUser(currentUser.id, blocked, target);
      setProfile({ ...profile, blockedUsers: next });
      toast.success(`${target.name} blocked`, { description: "You won't see their messages or activities." });
      return true;
    } catch {
      toast.error("Could not block — please try again");
      return false;
    }
  };

  const unblock = async (targetId: string) => {
    if (!currentUser || !profile) return;
    try {
      const next = await unblockUser(currentUser.id, blocked, targetId);
      setProfile({ ...profile, blockedUsers: next });
      toast("User unblocked");
    } catch {
      toast.error("Could not unblock — please try again");
    }
  };

  return { blocked, isBlocked: (id: string) => blocked.some((b) => b.id === id), block, unblock };
}

/** Modal to report an activity, message or user. */
export function ReportDialog({ input, onClose }: { input: ReportInput | null; onClose: () => void }) {
  const currentUser = useCurrentUser();
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState("");
  const [sending, setSending] = useState(false);

  // Reset the form whenever the dialog closes, so the next report starts empty
  const close = () => { setReason(null); setDetails(""); onClose(); };

  if (!input) return null;
  const title = input.target === "activity" ? "Report activity" : input.target === "message" ? "Report message" : `Report ${input.reportedUserName}`;

  const send = async () => {
    if (!currentUser || !reason) return;
    setSending(true);
    try {
      await submitReport({ ...input, reason, details: details.trim() || undefined }, { id: currentUser.id, name: currentUser.name });
      toast.success("Report sent", { description: "Thanks — our team reviews reports within 24 hours." });
      close();
    } catch {
      toast.error("Could not send report — please try again");
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4" onClick={close}>
      <div
        role="dialog"
        aria-label={title}
        className="w-full sm:max-w-md bg-[#FFFFFF] dark:bg-[#141414] rounded-t-2xl sm:rounded-2xl p-5 flex flex-col gap-4 max-h-[90vh] overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold text-[#000000] dark:text-[#FFFFFF] flex items-center gap-2">
            <Flag className="h-4 w-4 text-[#E11900]" /> {title}
          </h2>
          <button onClick={close} aria-label="Close" className="p-1 rounded-full hover:bg-[#F6F6F6] dark:hover:bg-[#1A1A1A]">
            <X className="h-5 w-5 text-[#6B6B6B]" />
          </button>
        </div>
        {input.messageText && (
          <p className="text-sm text-[#6B6B6B] bg-[#F6F6F6] dark:bg-[#1A1A1A] rounded-lg px-3 py-2 line-clamp-3">
            &ldquo;{input.messageText}&rdquo;
          </p>
        )}
        <div className="flex flex-col gap-2">
          <p className="text-sm font-medium text-[#000000] dark:text-[#FFFFFF]">What&apos;s wrong?</p>
          {REPORT_REASONS.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => setReason(r.id)}
              className={cn(
                "text-left px-4 py-3 rounded-xl text-sm border transition-colors",
                reason === r.id
                  ? "border-[#000000] dark:border-[#FFFFFF] bg-[#F6F6F6] dark:bg-[#1A1A1A] font-medium text-[#000000] dark:text-[#FFFFFF]"
                  : "border-[#E2E2E2] dark:border-[#333333] text-[#000000] dark:text-[#FFFFFF] hover:bg-[#F6F6F6] dark:hover:bg-[#1A1A1A]"
              )}
            >
              {r.label}
            </button>
          ))}
        </div>
        <textarea
          value={details}
          onChange={(e) => setDetails(e.target.value)}
          maxLength={1000}
          placeholder="Add details (optional)"
          className="w-full min-h-[80px] px-3 py-2.5 text-sm bg-[#F6F6F6] dark:bg-[#1A1A1A] rounded-lg outline-none text-[#000000] dark:text-[#FFFFFF] resize-none"
        />
        <p className="text-xs text-[#6B6B6B]">
          If someone is in immediate danger, call 112. Reports are confidential — the person won&apos;t know who reported them.
        </p>
        <button onClick={send} disabled={!reason || sending} className="uber-btn w-full disabled:opacity-40 disabled:cursor-not-allowed">
          {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : "Send report"}
        </button>
      </div>
    </div>
  );
}

export interface MenuAction {
  label: string;
  icon: "report" | "block" | "unblock";
  onSelect: () => void;
  danger?: boolean;
}

/** Small "⋯" button with a popover of moderation actions. Guests are sent to log in. */
export function MoreMenu({ actions, label = "More options", className }: { actions: MenuAction[]; label?: string; className?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const currentUser = useCurrentUser();
  const router = useRouter();

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const Icon = { report: Flag, block: Ban, unblock: ShieldOff };
  return (
    <div className={cn("relative", className)} ref={ref}>
      <button
        type="button"
        aria-label={label}
        onClick={(e) => {
          e.stopPropagation();
          if (!currentUser) { router.push(loginUrl(window.location.pathname)); return; }
          setOpen(!open);
        }}
        className="p-1 rounded-full text-[#6B6B6B] hover:bg-[#E2E2E2] dark:hover:bg-[#333333]"
      >
        <MoreHorizontal className="h-4 w-4" />
      </button>
      {open && (
        <div className="absolute right-0 top-full mt-1 z-50 min-w-[180px] bg-[#FFFFFF] dark:bg-[#1A1A1A] border border-[#E2E2E2] dark:border-[#333333] rounded-xl shadow-xl p-1">
          {actions.map((a) => {
            const I = Icon[a.icon];
            return (
              <button
                key={a.label}
                type="button"
                onClick={(e) => { e.stopPropagation(); setOpen(false); a.onSelect(); }}
                className={cn(
                  "w-full flex items-center gap-2 px-3 py-2.5 rounded-lg text-sm text-left hover:bg-[#F6F6F6] dark:hover:bg-[#262626]",
                  a.danger ? "text-[#E11900]" : "text-[#000000] dark:text-[#FFFFFF]"
                )}
              >
                <I className="h-4 w-4" /> {a.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
