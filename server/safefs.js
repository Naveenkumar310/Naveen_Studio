import fs from 'node:fs';

// Reading a file from an outside folder without a gap between the check and the read (Phase 9). The caller has
// already resolved the real path and checked that it lies inside the allowed folder; this opens that path without
// following a link at the last step (O_NOFOLLOW), checks that the opened file is the same one that was checked
// (device and inode), is a plain file and within the size limit, and reads from the open file — so a file swapped
// for a link or another file after the check is refused, not read.

const fail = (message, status) => Object.assign(Error(message), { status });

/** Opens the checked file; returns { fd, stat }. `checked` is fs.statSync(real) taken when the path was checked. */
export function openChecked(real, checked, limit) {
    let fd;
    try { fd = fs.openSync(real, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW); }
    catch { throw fail('File not found', 404); }
    try {
        const st = fs.fstatSync(fd);
        if (!st.isFile() || st.dev !== checked.dev || st.ino !== checked.ino) throw fail('File not found', 404);
        if (limit !== undefined && st.size > limit) throw fail(`This file is larger than ${Math.round(limit / 1024)} KB, so it is not shown`, 413);
        return { fd, stat: st };
    } catch (e) { fs.closeSync(fd); throw e; }
}

/** The text of a checked file, read from the open file. */
export function readChecked(real, checked, limit) {
    const { fd, stat } = openChecked(real, checked, limit);
    try {
        const buf = Buffer.alloc(stat.size);
        let off = 0;
        while (off < stat.size) { const n = fs.readSync(fd, buf, off, stat.size - off, off); if (!n) break; off += n; }
        return { text: buf.subarray(0, off).toString('utf8'), stat };
    } finally { fs.closeSync(fd); }
}
