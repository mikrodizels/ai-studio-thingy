import React, { useEffect, useRef } from 'react';
import { SnapbackFxMeta } from '../lib/types';
import { renderFormattedChatText } from '../lib/format-text';
import { triggerSnapbackGlitchFx } from '../lib/snapbackFx';

interface SnapbackPhraseTextProps {
  text: string;
  snapbackFx?: SnapbackFxMeta;
  showSystemMessages: boolean;
  getBubbleEl: () => HTMLDivElement | null;
  playedFxIdsRef: React.MutableRefObject<Set<string>>;
}

const SNAPBACK_FX_FRESH_MS = 4000;

export function SnapbackPhraseText({
  text,
  snapbackFx,
  showSystemMessages,
  getBubbleEl,
  playedFxIdsRef,
}: SnapbackPhraseTextProps) {
  const phraseRef = useRef<HTMLSpanElement | null>(null);
  const getBubbleElRef = useRef(getBubbleEl);
  getBubbleElRef.current = getBubbleEl;

  const hasValidSpan = Boolean(
    snapbackFx &&
      snapbackFx.start >= 0 &&
      snapbackFx.end <= text.length &&
      snapbackFx.start < snapbackFx.end
  );

  const fxId = hasValidSpan ? snapbackFx?.id : undefined;
  const fxTriggeredAt = snapbackFx?.triggeredAt ?? 0;

  useEffect(() => {
    if (!fxId || !phraseRef.current) return;
    if (playedFxIdsRef.current.has(fxId)) return;
    if (Date.now() - fxTriggeredAt > SNAPBACK_FX_FRESH_MS) {
      playedFxIdsRef.current.add(fxId);
      return;
    }

    playedFxIdsRef.current.add(fxId);
    return triggerSnapbackGlitchFx({
      targetEl: phraseRef.current,
      edgeTargetEl: getBubbleElRef.current(),
      variant: 'phrase',
    });
  }, [fxId, fxTriggeredAt, playedFxIdsRef]);

  if (!hasValidSpan || !snapbackFx) {
    return <>{showSystemMessages ? text : renderFormattedChatText(text)}</>;
  }

  const prefix = text.slice(0, snapbackFx.start);
  const target = text.slice(snapbackFx.start, snapbackFx.end);
  const suffix = text.slice(snapbackFx.end);

  return (
    <>
      {prefix
        ? showSystemMessages
          ? prefix
          : renderFormattedChatText(prefix, `pre-${snapbackFx.id}`)
        : null}
      <span ref={phraseRef} className="inline">
        {showSystemMessages
          ? target
          : renderFormattedChatText(target, `sb-${snapbackFx.id}`)}
      </span>
      {suffix
        ? showSystemMessages
          ? suffix
          : renderFormattedChatText(suffix, `suf-${snapbackFx.id}`)
        : null}
    </>
  );
}
