/** Forgets the frontend state of sessions that ended (closed, deleted or lost). */
import { useCompletion } from "../editor/completionStore";
import { useEditor } from "../editor/editorStore";
import { usePlanCompare } from "../editor/planCompareStore";
import { useKeys } from "../keys/keysStore";
import { useSchemaEdits } from "../schema/schemaEditStore";
import { useSchema } from "../schema/schemaStore";
import { useWorkspace } from "./workspaceStore";

export function forgetEndedSessions(open: Set<string>): void {
  const known = new Set([
    ...Object.keys(useSchema.getState().trees),
    ...Object.keys(useWorkspace.getState().workspaces),
    ...Object.values(useSchemaEdits.getState().sessions),
    ...Object.keys(useCompletion.getState().defaults),
    ...Object.values(useEditor.getState().tabs).map((t) => t.sessionId),
    ...Object.keys(usePlanCompare.getState().pins),
    ...Object.keys(useKeys.getState().lists),
  ]);
  for (const sessionId of known) {
    if (open.has(sessionId)) continue;
    useSchema.getState().dropSession(sessionId);
    useWorkspace.getState().dropSession(sessionId);
    useCompletion.getState().dropSession(sessionId);
    useEditor.getState().dropSession(sessionId);
    useSchemaEdits.getState().dropSession(sessionId);
    usePlanCompare.getState().dropSession(sessionId);
    useKeys.getState().dropSession(sessionId);
  }
}
