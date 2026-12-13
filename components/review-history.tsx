"use client";

import { useEffect, useRef } from "react";
import { ArrowRight, Feather, X } from "lucide-react";
import type { Page } from "@/lib/model";

/** An immutable excerpt stays readable even after its live binding is gone. */
export default function ReviewHistory({ page, onClose }: { page: Page; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  const reviews = page.reviews.filter(r => r.status === "reviewed").reverse();
  return <dialog ref={dialog} className="notebook-dialog review-history" aria-labelledby="history-heading"
    onCancel={onClose} onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="dialog-heading">
      <h2 id="history-heading"><Feather size={18} />Past reviews</h2>
      <button className="icon-button" aria-label="Close past reviews" onClick={onClose}><X size={18} /></button>
    </div>
    <p>Earlier writing from “{page.title || "Untitled"}”</p>
    {reviews.map(review => {
      const date = new Date(review.completedAt ?? review.submittedAt);
      return <article key={review.id}>
        <time dateTime={date.toISOString()}>{date.toLocaleDateString(undefined, { dateStyle: "long" })}</time>
        <blockquote>{review.target?.quote ?? review.snapshotText}</blockquote>
        {review.corrections.map(c => <div key={c.id}>
          <p className="review-change"><span>{c.quote || "Insert"}</span><ArrowRight size={16} aria-label="Change to" /><span>{c.replacement || "Delete"}</span></p>
          <p>{c.explanation}</p>
        </div>)}
        {review.summary && <p>{review.summary}</p>}
      </article>;
    })}
  </dialog>;
}
