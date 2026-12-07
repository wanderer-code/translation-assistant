import type { RefObject } from 'react';

export function DualSearchBar({ input, query, setQuery, count, active, move, close }: {
  input: RefObject<HTMLInputElement | null>; query: string; setQuery: (query: string) => void;
  count: number; active: number; move: (delta: number) => void; close: () => void;
}) {
  return <div className="editorial-bar" role="search" aria-label="Search both panes">
    <input ref={input} className="editorial-input" aria-label="Search English and Persian" placeholder="Search both panes" dir="auto" value={query}
      onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        move(event.shiftKey ? -1 : 1);
      }} />
    <span role="status">{count ? `${active + 1} of ${count}` : query.trim() ? 'No matches' : 'Search English and Persian'}</span>
    <button className="button" disabled={!count} onClick={() => move(-1)}>Previous match</button>
    <button className="button" disabled={!count} onClick={() => move(1)}>Next match</button>
    <button className="button" onClick={close}>Close search</button>
  </div>;
}
