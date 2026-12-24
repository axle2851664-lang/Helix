import { useEffect, useState } from 'react';

import { useVictor } from '../VictorProvider.js';
import {
  stopwatchElapsed,
  timerRemaining,
  type KeeperRecord,
} from '../../time/TimeKeeper.js';
import { countdownReadout, elapsedReadout } from './readout.js';

/**
 * Timers, alarms and the stopwatch, down the right side.
 *
 * Your words: "when i set the timer, stopwatch or alarms it should
 * apear on the right side of the screen". Until now the only way to
 * see one was to open the clock overlay, which means a timer you set
 * and then stopped thinking about was a timer you could not see -
 * which is the whole reason for setting one.
 *
 * The right side because that is where the sphere lives, so Victor's
 * own things are in one column rather than scattered.
 *
 * IT IS NOT A CLOCK. Nothing appears here unless something is
 * actually running, and there is no idle state - an empty rail
 * renders nothing at all. The number comes from `Date.now()` on a
 * one-second interval, like the overlay's, so it is read from the
 * machine and never estimated.
 *
 * Seconds, not milliseconds. The overlay shows three decimal places
 * because you went there to look at the clock; a thing in the corner
 * of your eye updating thirty times a second is a distraction, and a
 * timer you are not watching does not need that precision.
 */
function line(record: KeeperRecord, now: number): { main: string; kind: string } {
  if (record.kind === 'timer') {
    const remaining = timerRemaining(record, now);
    return {
      main: record.ringing ? 'done' : countdownReadout(remaining).main,
      kind: record.label ?? 'timer',
    };
  }

  if (record.kind === 'stopwatch') {
    return {
      main: elapsedReadout(stopwatchElapsed(record, now)).main,
      kind: record.label ?? 'stopwatch',
    };
  }

  const at = new Date(record.at);
  return {
    main: at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    kind: record.label ?? 'alarm',
  };
}

export function TimeRail() {
  const { timekeeper } = useVictor();
  const [records, setRecords] = useState<readonly KeeperRecord[]>([]);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!timekeeper) return;
    const refresh = () => setRecords(timekeeper.list());
    refresh();
    return timekeeper.subscribe(refresh);
  }, [timekeeper]);

  /*
    One second, and only while something is running. A ticking
    interval with nothing to show is a wakeup a second for no reason,
    which on a laptop is a real cost for an empty rail.
  */
  useEffect(() => {
    if (records.length === 0) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [records.length]);

  if (records.length === 0) return null;

  return (
    <aside aria-label="Timers and alarms" className="hx-rail">
      {records.map((record) => {
        const { main, kind } = line(record, now);
        const ringing = record.kind === 'timer' && record.ringing;
        return (
          <div
            className={`hx-rail__item${ringing ? ' hx-rail__item--ringing' : ''}`}
            key={record.id}
          >
            <span className="hx-rail__time">{main}</span>
            <span className="hx-rail__kind">{kind}</span>
          </div>
        );
      })}
    </aside>
  );
}
