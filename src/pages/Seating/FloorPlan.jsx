import React, { useLayoutEffect, useRef, useState } from "react";
import {
    seatId,
    tableSize,
    roomSize,
    clampToRoom,
    snapTable,
    tableEnds,
    endSeats,
    normalizeRot,
    withDefaults,
    COUPLE_SEATS,
    GRID,
} from "./layout";

const FloorPlan = ({
    tables,
    guests,
    seatMap,
    isAdmin,
    highlightSeats,
    hoverTarget,
    onSeatPointerDown,
    selectedId,
    onSelect,
    onMoveTable,
    placing,
    onPlace,
    snap,
    zoom = 1,
    t,
}) => {
    const room = roomSize(tables);

    // Table being dragged ({ id, x, y, rot }) and the add-table preview.
    const [moving, setMoving] = useState(null);
    const [preview, setPreview] = useState(null);

    const shown = tables.map((table) =>
        moving?.id === table.id ? moving : table,
    );
    const ends = tableEnds(shown);

    // Shrink the whole room to fit the available width instead of scrolling.
    const fitRef = useRef(null);
    const roomRef = useRef(null);
    const [fit, setFit] = useState({ scale: 1, width: 0, height: 0 });

    useLayoutEffect(() => {
        const measure = () => {
            const box = fitRef.current?.parentElement;
            const el = roomRef.current;
            if (!box || !el) return;
            const width = el.offsetWidth;
            const height = el.offsetHeight;
            const scale = Math.min(1, box.clientWidth / width);
            setFit((prev) =>
                prev.scale === scale &&
                prev.width === width &&
                prev.height === height
                    ? prev
                    : { scale, width, height },
            );
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(fitRef.current.parentElement);
        observer.observe(roomRef.current);
        return () => observer.disconnect();
    }, []);

    // Screen point -> room coordinates (inside the 4px border).
    const toRoom = (clientX, clientY) => {
        const rect = roomRef.current.getBoundingClientRect();
        const scale = fit.scale * zoom || 1;
        return {
            x: (clientX - rect.left) / scale - 4,
            y: (clientY - rect.top) / scale - 4,
        };
    };

    // Snap, then clamp again so a grid step never pushes a table into a wall.
    const settle = (pos) =>
        clampToRoom(snapTable(clampToRoom(pos, room), tables, snap), room);

    const placeAt = (clientX, clientY, rot) =>
        settle(withDefaults({ id: null, ...toRoom(clientX, clientY), rot }));

    const startTableDrag = (e, table) => {
        if (!isAdmin || placing || e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        onSelect(table.id);
        const scale = fit.scale * zoom || 1;
        let pos = table;

        const onMove = (ev) => {
            pos = settle({
                ...table,
                x: table.x + (ev.clientX - e.clientX) / scale,
                y: table.y + (ev.clientY - e.clientY) / scale,
            });
            setMoving(pos);
        };
        const onEnd = (ev) => {
            window.removeEventListener("pointermove", onMove);
            window.removeEventListener("pointerup", onEnd);
            window.removeEventListener("pointercancel", onEnd);
            setMoving(null);
            if (ev.type !== "pointerup") return;
            if (pos.x !== table.x || pos.y !== table.y) onMoveTable(pos);
        };

        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", onEnd);
        window.addEventListener("pointercancel", onEnd);
    };

    const roomHandlers = isAdmin
        ? {
              onPointerMove: (e) => {
                  if (placing) {
                      setPreview(placeAt(e.clientX, e.clientY, placing.rot));
                  }
              },
              onPointerLeave: () => setPreview(null),
              onPointerDown: (e) => {
                  if (placing) {
                      if (e.button !== 0) return;
                      onPlace(placeAt(e.clientX, e.clientY, placing.rot));
                      setPreview(null);
                  } else if (e.target === e.currentTarget) {
                      onSelect(null);
                  }
              },
          }
        : {};

    const renderSeat = (id, extraClass = "", interactive = true) => {
        const gid = interactive ? seatMap[id] : null;
        const name = gid ? guests[gid] : null;
        const classes = [
            "seat",
            extraClass,
            name ? "is-filled" : "is-empty",
            highlightSeats.has(id) ? "is-highlight" : "",
            hoverTarget === id ? "is-over" : "",
        ].join(" ");

        return (
            <div
                key={id}
                className={classes}
                data-seat={interactive ? id : undefined}
                title={name || ""}
                onPointerDown={
                    isAdmin && gid && !placing
                        ? (e) => onSeatPointerDown(e, gid, id)
                        : undefined
                }
            >
                {name && <span className="seat-name">{name}</span>}
            </div>
        );
    };

    const renderTable = (table, number, end, extraClass, interactive) => {
        const rot = normalizeRot(table.rot);
        const size = tableSize(table);
        const kinds = endSeats(table, end);
        const classes = [
            "table",
            extraClass,
            table.baby ? "is-baby" : "",
            rot > 90 && rot < 270 ? "is-flipped" : "",
        ].join(" ");
        const side = (s) =>
            Array.from({ length: table.seatsPerSide }, (_, i) =>
                renderSeat(seatId(table.id, s, i), "", interactive),
            );
        const renderEnd = (where) => {
            if (kinds[where] === "seat") {
                return renderSeat(
                    seatId(table.id, where === "left" ? "l" : "r"),
                    `seat--end seat--${where}`,
                    interactive,
                );
            }
            if (kinds[where] === "baby") {
                return (
                    <div className={`baby-seats baby-seats--${where}`}>
                        {Array.from({ length: table.babySeats }, (_, i) =>
                            renderSeat(
                                seatId(table.id, "baby", i),
                                "seat--baby",
                                interactive,
                            ),
                        )}
                    </div>
                );
            }
            return null;
        };
        return (
            <div
                className={classes}
                key={table.id ?? "preview"}
                style={{
                    left: table.x - size.w / 2,
                    top: table.y - size.h / 2,
                    width: size.w,
                    height: size.h,
                    transform: rot ? `rotate(${rot}deg)` : undefined,
                }}
            >
                <div className="seat-row">{side("a")}</div>
                <div
                    className="table-surface"
                    onPointerDown={
                        isAdmin && interactive
                            ? (e) => startTableDrag(e, table)
                            : undefined
                    }
                >
                    {number && (
                        <span className="table-label">
                            {t.table} {number}
                        </span>
                    )}
                </div>
                <div className="seat-row">{side("b")}</div>
                {renderEnd("left")}
                {renderEnd("right")}
            </div>
        );
    };

    const roomClasses = [
        "room",
        isAdmin && snap ? "show-grid" : "",
        placing ? "is-placing" : "",
    ].join(" ");

    return (
        <div
            className="plan-fit"
            ref={fitRef}
            style={{
                width: fit.width * fit.scale * zoom || undefined,
                height: fit.height * fit.scale * zoom || undefined,
            }}
        >
            <div
                className={roomClasses}
                ref={roomRef}
                style={{
                    width: room.width,
                    height: room.height,
                    transform: `scale(${fit.scale * zoom})`,
                    "--grid": `${GRID}px`,
                }}
                {...roomHandlers}
            >
                <div className="fixture fixture--food">{t.food}</div>
                <div className="fixture fixture--dj">
                    <span>DJ</span>
                </div>
                <div className="fixture fixture--couple">{t.couple}</div>
                <div className="fixture fixture--round fixture--flowers">
                    {t.flowers}
                </div>
                <div className="fixture fixture--round fixture--cake">
                    {t.cake}
                </div>
                <div className="fixture fixture--gifts">{t.gifts}</div>
                <div className="couple-seats">
                    {COUPLE_SEATS.map((id) => renderSeat(id))}
                </div>

                {shown.map((table, i) =>
                    renderTable(
                        table,
                        i + 1,
                        ends[i],
                        [
                            moving?.id === table.id ? "is-moving" : "",
                            isAdmin && selectedId === table.id
                                ? "is-selected"
                                : "",
                        ].join(" "),
                        true,
                    ),
                )}

                {placing &&
                    preview &&
                    renderTable(
                        { ...preview, id: "preview" },
                        null,
                        { left: true, right: true },
                        "is-preview",
                        false,
                    )}

                <div className="room-door">
                    <span>{t.door}</span>
                </div>
                <div className="room-door room-door--bar">
                    <span>{t.bar}</span>
                </div>
                <div className="room-door room-door--side room-door--bath-top">
                    <span>{t.bathroom}</span>
                </div>
                <div className="room-door room-door--side room-door--bath-bottom">
                    <span>{t.bathroom}</span>
                </div>
            </div>
        </div>
    );
};

export default FloorPlan;
