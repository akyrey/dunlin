import { Button } from "@roost/ui";
import { useState } from "react";

import { type ShownPlan, PlanCompare } from "./PlanCompare";
import { usePlanCompare } from "./planCompareStore";
import { PlanView } from "./PlanView";

/** The Plan sub-tab: the tab's plan, a way to pin it, and the comparison with the session's
 * pinned plan when there is one (D-047). */
export function PlanPanel({
  explained,
  sessionId,
  tabTitle,
}: {
  explained: ShownPlan;
  sessionId: string;
  tabTitle: string;
}) {
  const pinned = usePlanCompare((s) => s.pins[sessionId]);
  const { pin, unpin } = usePlanCompare.getState();
  const [comparing, setComparing] = useState(true);
  const isPinned = pinned?.report === explained.report;
  const canCompare = pinned !== undefined && !isPinned;
  const pinThis = () => {
    pin(sessionId, { ...explained, tab: tabTitle });
  };
  return (
    <div className="flex h-full flex-col">
      <div className="flex shrink-0 items-center gap-1 border-b border-zinc-800/70 px-2 py-0.5 text-[11px] text-zinc-500">
        {isPinned ? (
          <span className="px-1">
            Pinned as A. Explain another statement on this connection to compare.
          </span>
        ) : (
          <Button
            variant="ghost"
            className="py-0 text-[11px]"
            title="Keep this plan; plans explained next on this connection are compared with it"
            onClick={pinThis}
          >
            {pinned ? "Pin this as A instead" : "Pin for comparison"}
          </Button>
        )}
        {canCompare && (
          <>
            <Button
              variant={comparing ? "secondary" : "ghost"}
              aria-pressed={comparing}
              className="py-0 text-[11px]"
              onClick={() => {
                setComparing(true);
              }}
            >
              Compare with A
            </Button>
            <Button
              variant={comparing ? "ghost" : "secondary"}
              aria-pressed={!comparing}
              className="py-0 text-[11px]"
              onClick={() => {
                setComparing(false);
              }}
            >
              Plan only
            </Button>
          </>
        )}
        {pinned && (
          <Button
            variant="ghost"
            className="ml-auto py-0 text-[11px]"
            onClick={() => {
              unpin(sessionId);
            }}
          >
            Unpin
          </Button>
        )}
      </div>
      <div className="min-h-0 flex-1">
        {canCompare && comparing ? (
          <PlanCompare pinned={pinned} shown={explained} sessionId={sessionId} />
        ) : (
          <PlanView
            report={explained.report}
            sql={explained.sql}
            analyzed={explained.analyzed}
            sessionId={sessionId}
          />
        )}
      </div>
    </div>
  );
}
