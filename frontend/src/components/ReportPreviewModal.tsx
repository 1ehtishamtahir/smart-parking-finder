"use client";

import React, { useEffect, useRef } from "react";
import { CheckCircle2, FileText, Lock, Send, X } from "lucide-react";
import type { ReportPreview, UserRole } from "@/lib/types";
import { MarkdownReport } from "./MarkdownReport";

interface ReportPreviewModalProps {
  open: boolean;
  preview: ReportPreview | null;
  role: UserRole;
  posting: boolean;
  alreadyPostedMessage: string | null;
  onClose: () => void;
  onPost: () => Promise<void>;
}

export function ReportPreviewModal({
  open,
  preview,
  role,
  posting,
  alreadyPostedMessage,
  onClose,
  onPost,
}: ReportPreviewModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open && !dlg.open) {
      dlg.showModal();
    } else if (!open && dlg.open) {
      dlg.close();
    }
  }, [open]);

  if (!open || !preview) return null;

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      className="rounded-2xl border border-[#DCDFE4] p-0 max-w-2xl w-[calc(100%-2rem)] shadow-2xl m-auto bg-white"
    >
      <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#DCDFE4] bg-[#F7F8F9]">
        <div className="flex items-center gap-2">
          <FileText className="w-4 h-4 text-[#0C66E4]" />
          <h2 className="text-sm font-bold text-[#172B4D]">
            Preview Decision Report — {preview.work_item_key}
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close report preview"
          className="p-1 rounded-md text-[#44546F] hover:bg-[#EBECF0]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-5 space-y-4 max-h-[70vh] overflow-y-auto">
        <div className="rounded-lg bg-[#FFF7D6] border border-[#F5CD47] px-3 py-2 text-xs text-[#7F5F01]">
          Human review required before posting. Clicking <strong>Post Report</strong> writes one idempotent comment to this Jira work item (duplicate clicks will never post a second comment).
        </div>

        <div className="rounded-xl border border-[#DCDFE4] bg-white p-4">
          <MarkdownReport markdown={preview.markdown} />
        </div>

        {alreadyPostedMessage && (
          <div className="flex items-center gap-2 rounded-lg border border-[#1F845A] bg-[#DCFFF1] px-3 py-2 text-xs font-semibold text-[#164B35]">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{alreadyPostedMessage}</span>
          </div>
        )}

        {role === "viewer" && (
          <div className="flex items-center gap-2 rounded-lg border border-[#F5CD47] bg-[#FFF7D6] px-3 py-2 text-xs font-semibold text-[#7F5F01]">
            <Lock className="w-4 h-4 shrink-0" />
            <span>
              Read-only Viewer role cannot post comments to Jira work items. Switch to Editor in the top bar to post.
            </span>
          </div>
        )}
      </div>

      <div className="flex items-center justify-between gap-2 px-5 py-3.5 border-t border-[#DCDFE4] bg-[#F7F8F9]">
        <span className="text-[11px] text-[#626F86] font-mono">
          Idempotency key: {preview.idempotency_key.slice(0, 12)}
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[#DCDFE4] bg-white px-3.5 py-2 text-xs font-semibold text-[#172B4D] hover:bg-[#F1F2F4]"
          >
            Close
          </button>
          <button
            type="button"
            disabled={posting || role === "viewer"}
            onClick={() => void onPost()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#0C66E4] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0055CC] disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" />
            {posting ? "Posting..." : "Post Report to Work Item"}
          </button>
        </div>
      </div>
    </dialog>
  );
}
