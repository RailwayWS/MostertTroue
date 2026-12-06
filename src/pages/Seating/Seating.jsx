import React, { useState, useEffect, useLayoutEffect, useRef } from "react";
import { useLanguage } from "../../context/LanguageContext";
import PageNavbar from "../../components/Navbar/PageNavbar";
import FloorPlan from "./FloorPlan";
import ConfigField from "./ConfigField";
import {
    resolveLayout,
    resizeTable,
    TABLE_LIMITS,
    nextTableId,
    normalizeRot,
    tableIdOfSeat,
} from "./layout";
import guestList from "./guests.json";
import published from "./seating.json";
import "./Seating.css";

// Temporary site — admin login is hardcoded on purpose.
const ADMIN_USERNAME = "admin";
const ADMIN_PASSWORD = "mostert2026";
const ADMIN_SESSION_KEY = "seating-admin";

const DRAFT_KEY = "seating-draft";
const SNAP_KEY = "seating-snap";

// Names come from GuestList.ods (run `python3 guestlist.py` to refresh).
const GUESTS = Object.fromEntries(guestList.map((name) => [name, name]));

const readDraft = () => {
    try {
        return JSON.parse(localStorage.getItem(DRAFT_KEY)) || null;
    } catch {
        return null;
    }
};

const writeDraft = (value) => {
    try {
        if (value) localStorage.setItem(DRAFT_KEY, JSON.stringify(value));
        else localStorage.removeItem(DRAFT_KEY);
    } catch {
        // storage unavailable — the draft only lives until the page closes
    }
};

const readSnap = () => {
    try {
        return localStorage.getItem(SNAP_KEY) !== "0";
    } catch {
        return true;
    }
};

const writeSnap = (value) => {
    try {
        localStorage.setItem(SNAP_KEY, value ? "1" : "0");
    } catch {
        // storage unavailable — snapping just resets to on next visit
    }
};

const readAdminSession = () => {
    try {
        return sessionStorage.getItem(ADMIN_SESSION_KEY) === "1";
    } catch {
        return false;
    }
};

const writeAdminSession = (value) => {
    try {
        if (value) sessionStorage.setItem(ADMIN_SESSION_KEY, "1");
        else sessionStorage.removeItem(ADMIN_SESSION_KEY);
    } catch {
        // storage unavailable — admin just has to log in again
    }
};

const ZOOM_LEVELS = [1, 1.5, 2, 3, 4]; // 1 = whole room fits the screen

const findDropTarget = (x, y) => {
    const el = document.elementFromPoint(x, y);
    const seat = el?.closest("[data-seat]");
    if (seat) return seat.dataset.seat;
    if (el?.closest("[data-drop='panel']")) return "panel";
    return null;
};

const Seating = () => {
    const { lang } = useLanguage();
    const af = lang === "af";

    const [draft, setDraft] = useState(readDraft);
    const [notice, setNotice] = useState("");

    const [isAdmin, setIsAdmin] = useState(readAdminSession);
    const [showLogin, setShowLogin] = useState(false);
    const [loginForm, setLoginForm] = useState({ user: "", pass: "" });
    const [loginError, setLoginError] = useState(false);

    const [search, setSearch] = useState("");
    const [panelSearch, setPanelSearch] = useState("");

    const [drag, setDrag] = useState(null);
    const [hoverTarget, setHoverTarget] = useState(null);

    // Table tools (admin): selected table, add-table mode, grid snapping.
    const [selectedId, setSelectedId] = useState(null);
    const [placing, setPlacing] = useState(null); // { rot } while adding
    const [snap, setSnap] = useState(readSnap);

    // Zoom on the floor plan. Zooming keeps the middle of the view in place.
    const [zoom, setZoom] = useState(1);
    const planRef = useRef(null);
    const zoomCenter = useRef(null);

    const changeZoom = (next) => {
        const el = planRef.current;
        if (el) {
            zoomCenter.current = {
                x: (el.scrollLeft + el.clientWidth / 2) / el.scrollWidth,
                y: (el.scrollTop + el.clientHeight / 2) / el.scrollHeight,
            };
        }
        setZoom(next);
    };

    const zoomStep = (dir) => {
        const i = ZOOM_LEVELS.indexOf(zoom) + dir;
        if (i >= 0 && i < ZOOM_LEVELS.length) changeZoom(ZOOM_LEVELS[i]);
    };

    useLayoutEffect(() => {
        const el = planRef.current;
        const c = zoomCenter.current;
        if (!el || !c) return;
        el.scrollLeft = c.x * el.scrollWidth - el.clientWidth / 2;
        el.scrollTop = c.y * el.scrollHeight - el.clientHeight / 2;
        zoomCenter.current = null;
    }, [zoom]);

    // Guests always see the published seating.json; admins work on a draft
    // kept in this browser until they download it.
    const guests = GUESTS;
    const current = resolveLayout(isAdmin && draft ? draft : published, guests);
    const { tables, seatIds, seatMap, guestSeat } = current;
    const rawAssignments =
        (isAdmin && draft ? draft : published).assignments || {};

    const saveDraft = (changes) => {
        const next = {
            assignments: changes.assignments ?? rawAssignments,
            tables: changes.tables ?? tables,
        };
        setDraft(next);
        writeDraft(next);
        setNotice("");
    };

    const publishedLayout = resolveLayout(published, guests);
    const snapshot = (l) =>
        JSON.stringify({
            tables: l.tables,
            seats: Object.entries(l.seatMap).sort(),
        });
    const isDirty =
        draft !== null && snapshot(current) !== snapshot(publishedLayout);

    const tableNumber = (seat) =>
        tables.findIndex((table) => table.id === tableIdOfSeat(seat)) + 1;
    const selectedTable = tables.find((table) => table.id === selectedId);

    const moveTable = (pos) =>
        saveDraft({
            tables: tables.map((table) =>
                table.id === pos.id ? { ...pos } : table,
            ),
        });

    const startPlacing = () => {
        setSelectedId(null);
        setPlacing((p) => (p ? null : { rot: 0 }));
    };

    const placeTable = (pos) => {
        const id = nextTableId(tables);
        saveDraft({
            tables: [...tables, { ...pos, id }],
        });
        setPlacing(null);
        setSelectedId(id);
    };

    const rotate = (delta) => {
        if (placing) {
            setPlacing((p) => ({ rot: normalizeRot(p.rot + delta) }));
            return;
        }
        if (!selectedId) return;
        saveDraft({
            tables: tables.map((table) =>
                table.id === selectedId
                    ? { ...table, rot: normalizeRot(table.rot + delta) }
                    : table,
            ),
        });
    };

    // Guests sitting at a deleted table go back to the unassigned list.
    const deleteSelected = () => {
        if (!selectedId) return;
        saveDraft({
            tables: tables.filter((table) => table.id !== selectedId),
        });
        setSelectedId(null);
    };

    const toggleSnap = () => {
        setSnap((v) => {
            writeSnap(!v);
            return !v;
        });
    };

    // Keyboard: R / Shift+R rotate, Delete removes, Escape cancels.
    useEffect(() => {
        if (!isAdmin) return;
        const onKey = (e) => {
            if (e.target.closest?.("input, textarea")) return;
            if (e.key === "r" || e.key === "R") {
                rotate(e.shiftKey ? -45 : 45);
            } else if (e.key === "Delete" || e.key === "Backspace") {
                deleteSelected();
            } else if (e.key === "Escape") {
                setPlacing(null);
                setSelectedId(null);
            }
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    });

    // --- Drag & drop (pointer events so it works with mouse and touch) ---

    const dropGuest = (gid, fromSeat, target) => {
        const updates = {};
        for (const [s, g] of Object.entries(rawAssignments)) {
            if (g === gid) updates[s] = null;
        }
        if (target !== "panel") {
            const occupant = seatMap[target];
            if (occupant === gid) return;
            // Dropping onto someone swaps them into the seat we came from.
            if (occupant && fromSeat) updates[fromSeat] = occupant;
            updates[target] = gid;
        }
        if (Object.keys(updates).length === 0) return;
        const next = { ...rawAssignments };
        for (const [s, g] of Object.entries(updates)) {
            if (g) next[s] = g;
            else delete next[s];
        }
        saveDraft({ assignments: next });
    };

    const startDrag = (e, gid, fromSeat = null) => {
        if (!isAdmin || e.button !== 0) return;
        e.preventDefault();
        setDrag({ gid, x: e.clientX, y: e.clientY });

        const onMove = (ev) => {
            setDrag((d) => d && { ...d, x: ev.clientX, y: ev.clientY });
            setHoverTarget(findDropTarget(ev.clientX, ev.clientY));
        };
        const onEnd = (ev) => {
            window.removeEventListener("pointermove", onMove);
            window.removeEventListener("pointerup", onEnd);
            window.removeEventListener("pointercancel", onEnd);
            setDrag(null);
            setHoverTarget(null);
            if (ev.type !== "pointerup") return;
            const target = findDropTarget(ev.clientX, ev.clientY);
            if (target) dropGuest(gid, fromSeat, target);
        };

        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", onEnd);
        window.addEventListener("pointercancel", onEnd);
    };

    // --- Admin actions ---

    // Table properties (admin): people per side, head seats, baby table.
    const updateTable = (changes) => {
        if (!selectedId) return;
        let next = tables;
        if (changes.seatsPerSide !== undefined) {
            next = resizeTable(next, selectedId, changes.seatsPerSide);
        }
        next = next.map((table) =>
            table.id === selectedId ? { ...table, ...changes } : table,
        );
        saveDraft({ tables: next });
    };

    const clearSeats = () => {
        const msg = af
            ? "Verwyder almal van hul sitplekke?"
            : "Remove everyone from their seats?";
        if (!window.confirm(msg)) return;
        saveDraft({ assignments: {} });
    };

    const resetDraft = () => {
        const msg = af
            ? "Gooi jou veranderinge weg en begin weer by die gepubliseerde sitplan?"
            : "Throw away your changes and go back to the published plan?";
        if (!window.confirm(msg)) return;
        setDraft(null);
        writeDraft(null);
        setNotice("");
    };

    // Only valid seats go in the file, so stale assignments get cleaned up.
    const downloadSeating = () => {
        const file = { assignments: seatMap, tables };
        const blob = new Blob([JSON.stringify(file, null, 4) + "\n"], {
            type: "application/json",
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "seating.json";
        a.click();
        URL.revokeObjectURL(url);
        setNotice(t.publishHint);
    };

    const handleLogin = (e) => {
        e.preventDefault();
        if (
            loginForm.user.trim() === ADMIN_USERNAME &&
            loginForm.pass === ADMIN_PASSWORD
        ) {
            setIsAdmin(true);
            writeAdminSession(true);
            setShowLogin(false);
            setLoginForm({ user: "", pass: "" });
            setLoginError(false);
        } else {
            setLoginError(true);
        }
    };

    const logout = () => {
        setIsAdmin(false);
        writeAdminSession(false);
    };

    // --- Guest search (public side) ---

    const query = search.trim().toLowerCase();
    const matches =
        query.length >= 2
            ? Object.entries(seatMap)
                  .filter(([, gid]) =>
                      guests[gid].toLowerCase().includes(query),
                  )
                  .map(([seat, gid]) => ({ seat, name: guests[gid] }))
            : [];
    const highlightSeats = new Set(matches.map((m) => m.seat));
    const singleMatchSeat = matches.length === 1 ? matches[0].seat : null;

    useEffect(() => {
        if (!singleMatchSeat) return;
        document
            .querySelector(`[data-seat="${singleMatchSeat}"]`)
            ?.scrollIntoView({
                behavior: "smooth",
                block: "nearest",
                inline: "center",
            });
    }, [singleMatchSeat]);

    const unassigned = Object.entries(guests)
        .filter(([gid]) => !guestSeat[gid])
        .filter(([, name]) =>
            name.toLowerCase().includes(panelSearch.trim().toLowerCase()),
        )
        .sort(([, a], [, b]) => a.localeCompare(b));

    const totalGuests = Object.keys(guests).length;
    const seatedCount = Object.keys(guestSeat).length;

    const t = {
        title: af ? "Sitplekke" : "Seating Plan",
        placeholder: af ? "Tik jou naam hier..." : "Type your name here...",
        notFound: af
            ? "Naam nie gevind nie. Probeer asseblief weer."
            : "Name not found. Please try again.",
        comingSoon: af
            ? "Die sitplan word binnekort bekend gemaak."
            : "The seating plan will be revealed soon.",
        table: af ? "Tafel" : "Table",
        door: af ? "Deur" : "Door",
        food: af ? "Kos" : "Food",
        couple: af ? "Bruidspaar" : "Couple",
        flowers: af ? "Blomme" : "Flowers",
        cake: af ? "Koek" : "Cake",
        gifts: af ? "Geskenke" : "Gifts",
        bar: af ? "Kontant kroeg" : "Cash bar",
        bathroom: af ? "Badkamer" : "Bathroom",
        guests: af ? "Gaste" : "Guests",
        unassigned: af ? "Nog nie geplaas nie" : "Not seated yet",
        filter: af ? "Soek..." : "Filter...",
        allSeated: af ? "Almal het 'n plek 🎉" : "Everyone has a seat 🎉",
        seatsPerSide: af ? "Mense per kant" : "People per side",
        headSeats: af ? "Mense aan die koppe" : "People at the ends",
        babyTable: af ? "Baba-tafel" : "Baby table",
        babySeats: af ? "Babas aan die kop" : "Babies at the head",
        props: af ? "Eienskappe" : "Properties",
        tooFewSeats: af
            ? "Minder sitplekke as gaste."
            : "Fewer seats than guests.",
        seats: af ? "Sitplekke" : "Seats",
        seated: af ? "Geplaas" : "Seated",
        clear: af ? "Maak alle sitplekke skoon" : "Clear all seats",
        logout: af ? "Teken uit" : "Log out",
        login: af ? "Admin aanteken" : "Admin login",
        username: af ? "Gebruikersnaam" : "Username",
        password: af ? "Wagwoord" : "Password",
        loginBtn: af ? "Teken in" : "Log in",
        cancel: af ? "Kanselleer" : "Cancel",
        loginError: af
            ? "Verkeerde besonderhede."
            : "Wrong username or password.",
        download: af ? "Laai seating.json af" : "Download seating.json",
        reset: af ? "Begin oor" : "Reset",
        addTable: af ? "+ Tafel" : "+ Table",
        zoomIn: af ? "Zoem in" : "Zoom in",
        zoomOut: af ? "Zoem uit" : "Zoom out",
        zoomFit: af ? "Pas op skerm" : "Fit to screen",
        cancelAdd: af ? "Kanselleer" : "Cancel",
        deleteTable: af ? "Verwyder tafel" : "Delete table",
        snap: af ? "Rooster" : "Snap to grid",
        unpublished: af
            ? "Ongepubliseerde veranderinge — laai seating.json af om dit te publiseer."
            : "Unpublished changes — download seating.json to publish them.",
        publishHint: af
            ? "Vervang src/pages/Seating/seating.json met die afgelaaide lêer en deploy."
            : "Replace src/pages/Seating/seating.json with the downloaded file and deploy.",
    };

    let resultMessage = null;
    if (query.length >= 2) {
        if (matches.length === 1) {
            const { name, seat } = matches[0];
            resultMessage = seat.startsWith("couple")
                ? af
                    ? `Welkom, ${name}! Julle sit by die bruidspaar se tafel.`
                    : `Welcome, ${name}! You're at the couple's table.`
                : af
                  ? `Welkom, ${name}! Jy sit by Tafel ${tableNumber(seat)}.`
                  : `Welcome, ${name}! You're at Table ${tableNumber(seat)}.`;
        } else if (matches.length > 1) {
            resultMessage = af
                ? `${matches.length} name gevind — kyk vir die gemerkte sitplekke.`
                : `${matches.length} matches — see the highlighted seats.`;
        }
    }

    return (
        <div className={`seating-page ${drag ? "is-dragging" : ""}`}>
            <PageNavbar />

            <div className="seating-header">
                <h1 className="seating-title">{t.title}</h1>

                {!isAdmin && seatedCount === 0 && (
                    <p className="seating-subtitle">{t.comingSoon}</p>
                )}

                {!isAdmin && (
                    <>
                        <div className="search-container">
                            <input
                                type="text"
                                className="search-input"
                                placeholder={t.placeholder}
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                            />
                            <div className="search-icon">
                                <svg
                                    width="18"
                                    height="18"
                                    viewBox="0 0 24 24"
                                    fill="none"
                                    stroke="currentColor"
                                    strokeWidth="2"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                >
                                    <circle cx="11" cy="11" r="8" />
                                    <path d="m21 21-4.35-4.35" />
                                </svg>
                            </div>
                        </div>

                        {query.length >= 2 && (
                            <div
                                className={`search-result ${matches.length ? "found" : "not-found"}`}
                            >
                                {resultMessage || t.notFound}
                            </div>
                        )}
                    </>
                )}
            </div>

            {isAdmin && (
                <div className="admin-toolbar">
                    <div className="admin-stats">
                        {t.seats}: <strong>{seatIds.length}</strong> ·{" "}
                        {t.seated}: <strong>{seatedCount}</strong> /{" "}
                        {totalGuests}
                        {seatIds.length < totalGuests && (
                            <div className="admin-warning">{t.tooFewSeats}</div>
                        )}
                    </div>
                    <div className="admin-actions">
                        <button className="admin-btn" onClick={clearSeats}>
                            {t.clear}
                        </button>
                        <button className="admin-btn" onClick={resetDraft}>
                            {t.reset}
                        </button>
                        <button
                            className="admin-btn admin-btn--solid"
                            onClick={downloadSeating}
                        >
                            {t.download}
                        </button>
                        <button
                            className="admin-btn admin-btn--solid"
                            onClick={logout}
                        >
                            {t.logout}
                        </button>
                    </div>
                </div>
            )}

            {isAdmin && (
                <div className="table-tools">
                    <button
                        className={`admin-btn ${placing ? "admin-btn--solid" : ""}`}
                        onClick={startPlacing}
                    >
                        {placing ? t.cancelAdd : t.addTable}
                    </button>
                    <button
                        className="admin-btn"
                        onClick={() => rotate(-45)}
                        disabled={!selectedId && !placing}
                    >
                        <svg
                            width="14"
                            height="14"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            style={{ transform: "scaleX(-1)" }}
                        >
                            <path d="M21 12a9 9 0 1 1-3-6.7" />
                            <path d="M21 3v6h-6" />
                        </svg>
                        &nbsp;45°
                    </button>
                    <button
                        className="admin-btn"
                        onClick={() => rotate(45)}
                        disabled={!selectedId && !placing}
                    >
                        <svg
                            width="14"
                            height="14"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2.2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                        >
                            <path d="M21 12a9 9 0 1 1-3-6.7" />
                            <path d="M21 3v6h-6" />
                        </svg>
                        &nbsp;45°
                    </button>
                    <button
                        className="admin-btn"
                        onClick={deleteSelected}
                        disabled={!selectedId}
                    >
                        {t.deleteTable}
                    </button>
                    <label className="snap-toggle">
                        <input
                            type="checkbox"
                            checked={snap}
                            onChange={toggleSnap}
                        />
                        {t.snap}
                    </label>
                    {selectedTable && !placing && (
                        <div className="table-props">
                            <strong>
                                {t.table} {tables.indexOf(selectedTable) + 1} ·{" "}
                                {t.props}
                            </strong>
                            <ConfigField
                                key={`${selectedTable.id}-sps`}
                                label={t.seatsPerSide}
                                value={selectedTable.seatsPerSide}
                                min={TABLE_LIMITS.seatsPerSide[0]}
                                max={TABLE_LIMITS.seatsPerSide[1]}
                                onChange={(v) =>
                                    updateTable({ seatsPerSide: v })
                                }
                            />
                            <label className="snap-toggle">
                                <input
                                    type="checkbox"
                                    checked={selectedTable.headSeats}
                                    onChange={(e) =>
                                        updateTable({
                                            headSeats: e.target.checked,
                                        })
                                    }
                                />
                                {t.headSeats}
                            </label>
                            <label className="snap-toggle">
                                <input
                                    type="checkbox"
                                    checked={selectedTable.baby}
                                    onChange={(e) =>
                                        updateTable({ baby: e.target.checked })
                                    }
                                />
                                {t.babyTable}
                            </label>
                            {selectedTable.baby && (
                                <ConfigField
                                    key={`${selectedTable.id}-baby`}
                                    label={t.babySeats}
                                    value={selectedTable.babySeats}
                                    min={TABLE_LIMITS.babySeats[0]}
                                    max={TABLE_LIMITS.babySeats[1]}
                                    onChange={(v) =>
                                        updateTable({ babySeats: v })
                                    }
                                />
                            )}
                        </div>
                    )}
                </div>
            )}

            {isAdmin && (notice || isDirty) && (
                <div className="admin-notice">{notice || t.unpublished}</div>
            )}

            <div className={`seating-layout ${isAdmin ? "is-admin" : ""}`}>
                {isAdmin && (
                    <aside
                        className={`guest-panel ${hoverTarget === "panel" ? "is-over" : ""}`}
                        data-drop="panel"
                    >
                        <div className="guest-panel-head">
                            <h2>{t.unassigned}</h2>
                            <span className="guest-panel-count">
                                {totalGuests - seatedCount}
                            </span>
                        </div>

                        <input
                            type="text"
                            className="panel-input"
                            placeholder={t.filter}
                            value={panelSearch}
                            onChange={(e) => setPanelSearch(e.target.value)}
                        />

                        <ul className="guest-list">
                            {unassigned.map(([gid, name]) => (
                                <li
                                    key={gid}
                                    className="guest-chip"
                                    onPointerDown={(e) => startDrag(e, gid)}
                                >
                                    <span className="guest-chip-name">
                                        {name}
                                    </span>
                                </li>
                            ))}
                            {unassigned.length === 0 && totalGuests > 0 && (
                                <li className="guest-list-empty">
                                    {panelSearch ? "—" : t.allSeated}
                                </li>
                            )}
                        </ul>
                    </aside>
                )}

                <div className="plan-area">
                    <div className="zoom-controls">
                        <button
                            className="zoom-btn"
                            onClick={() => zoomStep(-1)}
                            disabled={zoom === ZOOM_LEVELS[0]}
                            aria-label={t.zoomOut}
                            title={t.zoomOut}
                        >
                            −
                        </button>
                        <span className="zoom-level">
                            {Math.round(zoom * 100)}%
                        </span>
                        <button
                            className="zoom-btn"
                            onClick={() => zoomStep(1)}
                            disabled={zoom === ZOOM_LEVELS.at(-1)}
                            aria-label={t.zoomIn}
                            title={t.zoomIn}
                        >
                            +
                        </button>
                        <button
                            className="zoom-btn zoom-btn--fit"
                            onClick={() => changeZoom(1)}
                            disabled={zoom === 1}
                        >
                            {t.zoomFit}
                        </button>
                    </div>
                    <div
                        className={`plan-scroll ${zoom > 1 ? "is-zoomed" : ""}`}
                        ref={planRef}
                    >
                        <FloorPlan
                            zoom={zoom}
                            guests={guests}
                            seatMap={seatMap}
                            isAdmin={isAdmin}
                            highlightSeats={highlightSeats}
                            hoverTarget={hoverTarget}
                            onSeatPointerDown={startDrag}
                            tables={tables}
                            selectedId={selectedId}
                            onSelect={setSelectedId}
                            onMoveTable={moveTable}
                            placing={placing}
                            onPlace={placeTable}
                            snap={snap}
                            t={t}
                        />
                    </div>
                </div>
            </div>

            {drag && (
                <div
                    className="drag-ghost"
                    style={{
                        transform: `translate(${drag.x}px, ${drag.y}px) translate(-50%, -50%)`,
                    }}
                >
                    {guests[drag.gid]}
                </div>
            )}

            {!isAdmin && (
                <button
                    className="admin-trigger"
                    aria-label={t.login}
                    onClick={() => setShowLogin(true)}
                >
                    <svg
                        width="14"
                        height="14"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                    >
                        <rect x="4" y="11" width="16" height="10" rx="2" />
                        <path d="M8 11V7a4 4 0 0 1 8 0v4" />
                    </svg>
                </button>
            )}

            {showLogin && (
                <div
                    className="login-overlay"
                    onClick={() => setShowLogin(false)}
                >
                    <form
                        className="login-modal"
                        onSubmit={handleLogin}
                        onClick={(e) => e.stopPropagation()}
                    >
                        <h2>{t.login}</h2>
                        <input
                            type="text"
                            className="panel-input"
                            placeholder={t.username}
                            autoComplete="username"
                            autoFocus
                            value={loginForm.user}
                            onChange={(e) =>
                                setLoginForm({
                                    ...loginForm,
                                    user: e.target.value,
                                })
                            }
                        />
                        <input
                            type="password"
                            className="panel-input"
                            placeholder={t.password}
                            autoComplete="current-password"
                            value={loginForm.pass}
                            onChange={(e) =>
                                setLoginForm({
                                    ...loginForm,
                                    pass: e.target.value,
                                })
                            }
                        />
                        {loginError && (
                            <p className="login-error">{t.loginError}</p>
                        )}
                        <div className="login-actions">
                            <button
                                type="button"
                                className="admin-btn"
                                onClick={() => setShowLogin(false)}
                            >
                                {t.cancel}
                            </button>
                            <button
                                type="submit"
                                className="admin-btn admin-btn--solid"
                            >
                                {t.loginBtn}
                            </button>
                        </div>
                    </form>
                </div>
            )}
        </div>
    );
};

export default Seating;
