import { useEffect, useState } from 'react';

// What a page shows while its data is on its way: nothing at first. On this Mac answers take milliseconds,
// so the page simply appears. Only when it takes longer than 2.5 seconds (the phone link) does one quiet line
// say so, so a slow screen never looks frozen.
export function Pending({ slow = 'Still on its way. The connection is slow.', small }: { slow?: string; small?: boolean }) {
    const [late, setLate] = useState(false);
    useEffect(() => { const t = setTimeout(() => setLate(true), 2500); return () => clearTimeout(t); }, []);
    return <div className={'pending' + (small ? ' sm' : '')} role="status" aria-busy="true">{late && <span>{slow}</span>}</div>;
}
