// The sheet of all keys, in the same shape as the menu.
import { useEffect, useRef } from 'react';

import { ALL_KEYS } from './allKeys';

const COLUMNS = [ALL_KEYS.slice(0, 2), ALL_KEYS.slice(2)];

export function Keys() {
  const sheet = useRef<HTMLDivElement>(null);
  // There is nothing to press in it, and a reader goes along it with the keyboard.
  useEffect(() => sheet.current?.focus({ preventScroll: true }), []);
  return (
    <div ref={sheet} className="all-keys" tabIndex={-1}>
      {COLUMNS.map((groups) => (
        <div key={groups[0]!.title}>
          {groups.map(({ title, rows }) => (
            <section key={title}>
              <h2>{title}</h2>
              <dl>
                {rows.map(({ keys, does }) => (
                  <div key={does}>
                    <dt>{does}</dt>
                    <dd>{keys.map((key) => <kbd key={key}>{key}</kbd>)}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      ))}
    </div>
  );
}
