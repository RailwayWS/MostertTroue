// Tables are stored as [{ id, x, y, rot, seatsPerSide, baby, babySeats }]:
// x/y is the table's centre in room pixels, rot is in degrees (multiples of
// 45). Seats are keyed by table id so deleting or reordering tables never
// moves a guest to another table.
//
// Seat ids:
//   "<table>-a-<i>" / "<table>-b-<i>"  the two long sides
//   "<table>-l" / "<table>-r"          the ends, when nothing touches them
//   "<table>-baby-<i>"                 baby seats at the head (left end)
//   "couple-0" / "couple-1"            the bride and groom's table
export const seatId = (tableId, side, pos) =>
    pos === undefined ? `${tableId}-${side}` : `${tableId}-${side}-${pos}`;

export const tableIdOfSeat = (id) => id.split("-")[0];

export const COUPLE_SEATS = ["couple-0", "couple-1"];

export const TABLE_DEFAULTS = {
    seatsPerSide: 3,
    headSeats: true, // someone sits at each free end
    baby: false,
    babySeats: 3,
};

// [min, max] for the table properties
export const TABLE_LIMITS = {
    seatsPerSide: [1, 8],
    babySeats: [1, 3],
};

const DEFAULT_TABLE_COUNT = 12;

export const withDefaults = (table) => ({ ...TABLE_DEFAULTS, ...table });

// --- Geometry (room pixels, before the zoom-to-fit scale) ---
// These must match the sizes in Seating.css.
export const SEAT_W = 66;
export const SEAT_H = 40;
const SEAT_GAP = 4;
const ROW_PAD = 4;
const SURFACE_H = 40;
const SURFACE_MARGIN = 6;
const END_W = 46; // room taken by a normal end seat
const BABY_END_W = 64; // room taken by the stacked baby seats

export const GRID = 20;
const ROOM_LEFT = 174; // keeps clear of the food table and DJ
const ROOM_RIGHT = 230; // keeps clear of the couple's table and seats
const ROOM_MIN_W = 1400;
const ROOM_MIN_H = 640;
const ROW_GAP = 90;
const SNAP_DISTANCE = 24;

export const tableSize = (table) => {
    const n = withDefaults(table).seatsPerSide;
    return {
        w: n * SEAT_W + (n - 1) * SEAT_GAP + 2 * ROW_PAD,
        h: 2 * SEAT_H + SURFACE_H + 2 * SURFACE_MARGIN,
    };
};

// Room size depends on the tables' sizes and count, not their positions, so
// it never changes while a table is being dragged.
export const roomSize = (tables) => {
    const widest = Math.max(0, ...tables.map((t) => tableSize(t).w));
    const perRow = Math.ceil(tables.length / 2);
    const { h } = tableSize({});
    return {
        width: Math.max(
            ROOM_MIN_W,
            ROOM_LEFT + 2 * BABY_END_W + perRow * widest + ROOM_RIGHT,
        ),
        height: Math.max(ROOM_MIN_H, 2 * h + ROW_GAP + 240),
    };
};

export const normalizeRot = (rot) => (((rot || 0) % 360) + 360) % 360;

const direction = (rot) => {
    const r = (normalizeRot(rot) * Math.PI) / 180;
    return { dx: Math.cos(r), dy: Math.sin(r) };
};

const round2 = (v) => Math.round(v * 100) / 100;

// Two long rows, tables touching end to end. Keeps ids, order and properties.
export const arrangeInTwoRows = (tables) => {
    const room = roomSize(tables);
    const perRow = Math.ceil(tables.length / 2);
    const rows = [tables.slice(0, perRow), tables.slice(perRow)];
    const { h } = tableSize({});
    const top = (room.height - (2 * h + ROW_GAP)) / 2;
    const widest = Math.max(
        ...rows.map((row) => row.reduce((n, t) => n + tableSize(t).w, 0)),
    );
    const left =
        ROOM_LEFT +
        BABY_END_W +
        (room.width - ROOM_LEFT - ROOM_RIGHT - 2 * BABY_END_W - widest) / 2;

    return rows.flatMap((row, r) => {
        let x = left;
        return row.map((table) => {
            const { w } = tableSize(table);
            const placed = {
                ...table,
                x: Math.round(x + w / 2),
                y: Math.round(top + r * (h + ROW_GAP) + h / 2),
                rot: 0,
            };
            x += w;
            return placed;
        });
    });
};

export const defaultTables = () =>
    arrangeInTwoRows(
        Array.from({ length: DEFAULT_TABLE_COUNT }, (_, i) => ({
            id: `t${i + 1}`,
        })),
    );

export const nextTableId = (tables) =>
    `t${Math.max(0, ...tables.map((t) => Number(t.id.slice(1)) || 0)) + 1}`;

// Keep the whole table (end seats included) inside the walls, whatever
// its rotation.
export const clampToRoom = (pos, room) => {
    const { w, h } = tableSize(pos);
    const { dx, dy } = direction(pos.rot);
    const halfLong =
        w / 2 + (pos.baby ? BABY_END_W : pos.headSeats === false ? 0 : END_W);
    const hx = Math.abs(dx) * halfLong + Math.abs(dy) * (h / 2);
    const hy = Math.abs(dy) * halfLong + Math.abs(dx) * (h / 2);
    const clamp = (v, half, max) =>
        round2(Math.min(Math.max(half, v), Math.max(half, max - half)));
    return {
        ...pos,
        x: clamp(pos.x, hx, room.width),
        y: clamp(pos.y, hy, room.height),
    };
};

// Where `b` would sit if it touched the right end of `a` (same rotation).
const rightOf = (a, b) => {
    const { dx, dy } = direction(a.rot);
    const gap = (tableSize(a).w + tableSize(b).w) / 2;
    return { x: a.x + gap * dx, y: a.y + gap * dy };
};

const touching = (a, b) => {
    if (normalizeRot(a.rot) !== normalizeRot(b.rot)) return false;
    const p = rightOf(a, b);
    return Math.hypot(p.x - b.x, p.y - b.y) < 2;
};

// With snapping on: lock onto the end of a nearby table with the same
// rotation, otherwise onto the grid.
export const snapTable = (pos, tables, snap) => {
    if (!snap) return pos;
    const rot = normalizeRot(pos.rot);
    for (const o of tables) {
        if (o.id === pos.id || normalizeRot(o.rot) !== rot) continue;
        const right = rightOf(o, pos);
        const { dx, dy } = direction(rot);
        const gap = (tableSize(o).w + tableSize(pos).w) / 2;
        const left = { x: o.x - gap * dx, y: o.y - gap * dy };
        for (const p of [right, left]) {
            if (Math.hypot(pos.x - p.x, pos.y - p.y) < SNAP_DISTANCE) {
                return { ...pos, x: round2(p.x), y: round2(p.y) };
            }
        }
    }
    return {
        ...pos,
        x: Math.round(pos.x / GRID) * GRID,
        y: Math.round(pos.y / GRID) * GRID,
    };
};

// Which ends of each table are free (nothing pushed against them).
export const tableEnds = (tables) =>
    tables.map((p) => ({
        left: !tables.some((o) => o.id !== p.id && touching(o, p)),
        right: !tables.some((o) => o.id !== p.id && touching(p, o)),
    }));

// What sits at each end of a table: "baby" (stacked baby seats), "seat"
// (one person) or null. Baby seats go on the head (left end) if it's free,
// otherwise the right end. Ends pushed against another table stay empty.
export const endSeats = (table, ends) => {
    const t = withDefaults(table);
    const baby = !t.baby
        ? null
        : ends.left
          ? "left"
          : ends.right
            ? "right"
            : null;
    const end = (side) =>
        baby === side ? "baby" : ends[side] && t.headSeats ? "seat" : null;
    return { left: end("left"), right: end("right") };
};

export const tableSeatIds = (table, ends) => {
    const t = withDefaults(table);
    const kinds = endSeats(t, ends);
    const endIds = (kind, single) =>
        kind === "baby"
            ? Array.from({ length: t.babySeats }, (_, i) =>
                  seatId(t.id, "baby", i),
              )
            : kind === "seat"
              ? [seatId(t.id, single)]
              : [];
    const ids = [...endIds(kinds.left, "l")];
    for (const side of ["a", "b"]) {
        for (let i = 0; i < t.seatsPerSide; i++)
            ids.push(seatId(t.id, side, i));
    }
    return [...ids, ...endIds(kinds.right, "r")];
};

// Change a table's length while keeping its head (left end) where it is.
// Tables pushed against its right end slide along so the row stays joined.
export const resizeTable = (tables, id, seatsPerSide) => {
    const target = tables.find((t) => t.id === id);
    const delta = tableSize({ seatsPerSide }).w - tableSize(target).w;
    const { dx, dy } = direction(target.rot);

    const chain = new Set();
    let edge = target;
    for (;;) {
        const next = tables.find((o) => !chain.has(o.id) && touching(edge, o));
        if (!next) break;
        chain.add(next.id);
        edge = next;
    }

    return tables.map((t) => {
        if (t.id === id) {
            return {
                ...t,
                seatsPerSide,
                x: round2(t.x + (delta / 2) * dx),
                y: round2(t.y + (delta / 2) * dy),
            };
        }
        if (chain.has(t.id)) {
            return {
                ...t,
                x: round2(t.x + delta * dx),
                y: round2(t.y + delta * dy),
            };
        }
        return t;
    });
};

// Turns stored seating data (published file or draft) into something
// renderable, dropping anything that no longer fits.
export const resolveLayout = (data, guests) => {
    const stored = Array.isArray(data?.tables) ? data.tables : defaultTables();
    const withProps = stored.map(withDefaults);
    const room = roomSize(withProps);
    const tables = withProps.map((t) => clampToRoom(t, room));
    const ends = tableEnds(tables);
    const seatIds = [
        ...COUPLE_SEATS,
        ...tables.flatMap((t, i) => tableSeatIds(t, ends[i])),
    ];

    // Only keep assignments that point at a seat that still exists and a
    // guest that still exists. Anyone dropped falls back to unassigned.
    const assignments = data?.assignments || {};
    const seatMap = {};
    const guestSeat = {};
    for (const id of seatIds) {
        const gid = assignments[id];
        if (gid && guests[gid] && !guestSeat[gid]) {
            seatMap[id] = gid;
            guestSeat[gid] = id;
        }
    }
    return { tables, seatIds, seatMap, guestSeat };
};
