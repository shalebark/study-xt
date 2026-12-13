import type { Editor } from '@tiptap/core';
import { annotationRange } from './annotation-editor.ts';
import { editorDocumentText, selectionDocumentRange } from './editor-formatting.ts';
import { validateReviewTarget, type ReviewTarget } from './model.ts';

/**
 * Paragraph separators count in the snapshot but have no inline mark of
 * their own. Check the same projection the seeder uses without dispatching it.
 * A hard break can be marked, so trimming newlines is not equivalent.
 */
export function reviewTargetForSelection(editor: Editor): ReviewTarget | null {
  const { doc, selection } = editor.state;
  if (selection.empty) return null;
  const range = selectionDocumentRange(doc, selection.from, selection.to);
  const text = editorDocumentText(doc);
  const quote = text.slice(range.start, range.end);
  if (!quote.trim()) return null;
  const target = validateReviewTarget(text, { ...range, quote });
  const mark = doc.type.schema.marks.reviewAnchor.create({reviewId:crypto.randomUUID()});
  return annotationRange(doc,target,mark) ? target : null;
}
