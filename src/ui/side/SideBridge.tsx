import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { ConversationMessage } from '../../conversations/ConversationStore.js';
import { openMainWindow } from '../../platform/dock.js';
import { hear, openSideIfAway, tellSide } from '../../platform/side.js';
import { LOCKED, readAsk, type SideAsk, type SideState } from '../../side/protocol.js';
import type { Turn } from '../chat/useTurn.js';
import type { ConsentQueue } from '../consent/ConsentQueue.js';
import { useSettings, useVictor } from '../VictorProvider.js';

/** Enough to read back through. The rest is in the main window. */
const MOST = 60;
/** As often as an eye can tell, and no more, however fast a reply arrives. */
const EVERY_MS = 60;

/**
 * The main window's end of the side chat.
 *
 * It draws nothing. It tells the side chat what there is to show and does what
 * it asks, through the same turn, the same conversation and the same question
 * box as everything else.
 */
export function SideBridge({ turn, conversationId, note, consent, onSay, onNew }: {
  turn: Turn;
  conversationId: string | null;
  note: string | null;
  consent: ConsentQueue;
  onSay: (text: string) => void;
  onNew: () => void;
}) {
  const { conversations, activity, desktop, voice } = useVictor();
  const { theme, reduceMotion } = useSettings(['theme', 'reduceMotion']);

  const [messages, setMessages] = useState<readonly ConversationMessage[]>([]);
  useEffect(() => {
    let live = true;
    const read = async () => {
      const open = conversationId === null ? null : await conversations.get(conversationId);
      if (live) setMessages(open?.messages.slice(-MOST) ?? []);
    };
    void read();
    const stop = conversations.subscribe(() => void read());
    return () => {
      live = false;
      stop();
    };
  }, [conversations, conversationId]);

  const [doing, setDoing] = useState(activity.current.label);
  useEffect(() => activity.subscribe((next) => setDoing(next.label)), [activity]);
  const [hands, setHands] = useState<string | null>(null);
  useEffect(() => desktop?.subscribe((state) => setHands(state.active ? state.doing : null)), [desktop]);

  const question = useSyncExternalStore((listener) => consent.subscribe(listener), () => consent.current, () => null);
  // A question on a window that is put away is one nobody can answer, and he
  // would wait on it for ever.
  useEffect(() => {
    if (question !== null) void openSideIfAway();
  }, [question]);

  const state: SideState = {
    locked: false, busy: turn.busy, doing, streaming: turn.streaming, messages, question, note, hands, theme, calm: reduceMotion,
  };
  const latest = useRef(state);
  latest.current = state;

  /** Whether anybody is looking. Nothing is sent to a side chat that is shut. */
  const open = useRef(false);
  const timer = useRef<number | null>(null);
  const tell = () => {
    if (!open.current || timer.current !== null) return;
    timer.current = window.setTimeout(() => {
      timer.current = null;
      void tellSide(latest.current);
    }, EVERY_MS);
  };
  useEffect(tell);
  useEffect(() => () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  }, []);

  const act = useRef<(ask: SideAsk) => void>(() => undefined);
  act.current = (ask) => {
    switch (ask.do) {
      case 'hello': open.current = true; return tell();
      case 'bye': open.current = false; return;
      case 'say': return turn.busy ? undefined : onSay(ask.text);
      case 'new': return onNew();
      case 'answer': return consent.answer(ask.id, ask.allowed, ask.always);
      case 'stop': voice.stopSpeaking(); return void desktop?.stop();
      case 'open': return void openMainWindow();
    }
  };
  useEffect(() => hear('side:ask', (payload) => {
    const ask = readAsk(payload);
    if (ask !== null) act.current(ask);
  }), []);

  return null;
}

/** While Victor is locked. Whatever the side chat was showing goes with it. */
export function SideLocked() {
  useEffect(() => {
    void tellSide(LOCKED);
    return hear('side:ask', (payload) => {
      const ask = readAsk(payload);
      if (ask?.do === 'open') void openMainWindow();
      else if (ask !== null && ask.do !== 'bye') void tellSide(LOCKED);
    });
  }, []);
  return null;
}
