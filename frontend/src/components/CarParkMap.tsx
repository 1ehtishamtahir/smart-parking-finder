"use client";

import React, { useId } from "react";
import type { Bay, BayType, GridPoint, SiteLayout } from "@/lib/types";

interface CarParkMapProps {
  layout: SiteLayout;
  occupiedBayIds?: Set<string>;
  highlightedBayId?: string | null;
  unreachableBayIds?: Set<string>;
  drivePath?: GridPoint[];
  walkPath?: GridPoint[];
  closedRows?: string[];
  overflowBays?: Bay[];
  reassignedBayIds?: Set<string>;
  interactive?: boolean;
  onBayClick?: (bayId: string) => void;
  onAisleClick?: (row: string, col: number) => void;
  onEntranceClick?: () => void;
  onDoorClick?: () => void;
  caption?: string;
}

const CELL_W = 54;
const CELL_H = 38;
const PAD_TOP = 46;

const BAY_STYLE: Record<
  BayType,
  { fill: string; stroke: string; text: string; code: string; label: string }
> = {
  standard: {
    fill: "#FFFFFF",
    stroke: "#8993A4",
    text: "#172B4D",
    code: "STD",
    label: "Standard (Employee)",
  },
  accessible: {
    fill: "#E9F2FF",
    stroke: "#0C66E4",
    text: "#0055CC",
    code: "ACC",
    label: "Accessible (Permit)",
  },
  ev: {
    fill: "#DCFFF1",
    stroke: "#1F845A",
    text: "#164B35",
    code: "EV",
    label: "EV Charger",
  },
  visitor: {
    fill: "#F3F0FF",
    stroke: "#5E4DB2",
    text: "#352C63",
    code: "VIS",
    label: "Visitor",
  },
  closed: {
    fill: "#FFECEB",
    stroke: "#C9372C",
    text: "#AE2E24",
    code: "CLS",
    label: "Closed",
  },
};

function handleKeyActivate(fn?: () => void) {
  if (!fn) return undefined;
  return (e: React.KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      fn();
    }
  };
}

export function CarParkMap({
  layout,
  occupiedBayIds,
  highlightedBayId,
  unreachableBayIds,
  drivePath = [],
  walkPath = [],
  closedRows = [],
  overflowBays = [],
  reassignedBayIds,
  interactive = false,
  onBayClick,
  onAisleClick,
  onEntranceClick,
  onDoorClick,
  caption,
}: CarParkMapProps) {
  const uid = useId().replace(/:/g, "");
  const closedRowSet = new Set(closedRows.map((r) => r.toLowerCase()));
  const blockedAisleSet = new Set(
    layout.blocked_aisles.map((a) => `${a.row.toLowerCase()}:${a.col}`)
  );

  // Dynamic left margin so long custom row names (e.g. "Row North") never clip
  const maxRowLen = Math.max(1, ...layout.rows.map((r) => r.length));
  const padLeft = Math.max(58, 36 + maxRowLen * 8);

  const gridToSvg = (pt: GridPoint): { cx: number; cy: number } => ({
    cx: padLeft + pt.x * CELL_W + CELL_W / 2,
    cy: PAD_TOP + pt.y * CELL_H + CELL_H / 2,
  });

  // Separate near-door accessible overflow from perimeter overflow, wrapping rows cleanly
  const accessibleOverflow = overflowBays.filter((b) => b.bay_type === "accessible");
  const perimeterOverflow = overflowBays.filter((b) => b.bay_type !== "accessible");
  const perimRows = Math.ceil(perimeterOverflow.length / Math.max(1, layout.bays_per_row));

  const maxGridY = 2 * layout.rows.length + (perimRows > 0 ? perimRows + 1 : 0);
  const svgWidth = padLeft + (layout.bays_per_row + 1) * CELL_W + 24;
  const svgHeight = PAD_TOP + (maxGridY + 1) * CELL_H + 24;

  const bayByKey = new Map<string, Bay>();
  for (const b of layout.bays) {
    bayByKey.set(`${b.row}:${b.col}`, b);
  }

  const drivePoints = drivePath
    .map((p) => {
      const { cx, cy } = gridToSvg(p);
      return `${cx},${cy}`;
    })
    .join(" ");

  // Route the visual pedestrian walk along the aisle and walkway edge so it never cuts across bay text labels
  const walkPoints = (() => {
    if (walkPath.length < 2) return "";
    const start = walkPath[0];
    const end = walkPath[walkPath.length - 1];
    const sPt = gridToSvg(start);
    const ePt = gridToSvg(end);
    const aisleY = PAD_TOP + Math.max(0, start.y - 1) * CELL_H + CELL_H / 2;
    const walkwayX = padLeft + CELL_W - 6; // Right edge of entry spine (clear corridor beside col 1)
    return [
      `${sPt.cx},${sPt.cy - 10}`,
      `${sPt.cx},${aisleY}`,
      `${walkwayX},${aisleY}`,
      `${walkwayX},${ePt.cy}`,
      `${ePt.cx},${ePt.cy}`,
    ].join(" ");
  })();

  const getPatternUrl = (bayType: BayType, isOccupied: boolean) => {
    if (isOccupied) return `url(#pat-occ-${uid})`;
    if (bayType === "accessible") return `url(#pat-acc-${uid})`;
    if (bayType === "ev") return `url(#pat-ev-${uid})`;
    if (bayType === "visitor") return `url(#pat-vis-${uid})`;
    if (bayType === "closed") return `url(#pat-cls-${uid})`;
    return undefined;
  };

  return (
    <div className="rounded-xl border border-[#DCDFE4] bg-white overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-[#F7F8F9] border-b border-[#DCDFE4]">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-[#44546F]">
            {caption || layout.name}
          </span>
          <span className="inline-flex items-center rounded-full bg-[#E9F2FF] px-2 py-0.5 text-[11px] font-semibold text-[#0055CC]">
            Simulated Map
          </span>
        </div>
        <span className="text-[11px] text-[#44546F]">
          Encoded by label, SVG pattern, and colour (accessible legend below)
        </span>
      </div>

      <div className="overflow-x-auto p-3">
        <svg
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          className="w-full min-w-[680px] h-auto select-none"
          role="img"
          aria-label={`Car park layout map for ${layout.name}`}
        >
          <defs>
            <pattern id={`pat-acc-${uid}`} width="6" height="6" patternUnits="userSpaceOnUse">
              <circle cx="3" cy="3" r="1.2" fill="#0C66E4" fillOpacity="0.28" />
            </pattern>
            <pattern
              id={`pat-ev-${uid}`}
              width="8"
              height="8"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(45)"
            >
              <line x1="0" y1="0" x2="0" y2="8" stroke="#1F845A" strokeWidth="1.6" strokeOpacity="0.32" />
            </pattern>
            <pattern id={`pat-vis-${uid}`} width="6" height="6" patternUnits="userSpaceOnUse">
              <line x1="0" y1="0" x2="0" y2="6" stroke="#5E4DB2" strokeWidth="1.4" strokeOpacity="0.28" />
            </pattern>
            <pattern
              id={`pat-cls-${uid}`}
              width="7"
              height="7"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(-45)"
            >
              <line x1="0" y1="0" x2="0" y2="7" stroke="#C9372C" strokeWidth="2" strokeOpacity="0.45" />
            </pattern>
            <pattern
              id={`pat-occ-${uid}`}
              width="6"
              height="6"
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(45)"
            >
              <rect width="6" height="6" fill="#172B4D" fillOpacity="0.82" />
              <line x1="0" y1="0" x2="0" y2="6" stroke="#FFFFFF" strokeWidth="1" strokeOpacity="0.22" />
            </pattern>
          </defs>

          {/* Building Edge Bar (Top Pedestrian Walkway) */}
          <rect
            x={padLeft + CELL_W}
            y={8}
            width={layout.bays_per_row * CELL_W}
            height={28}
            rx={6}
            fill="#F1F2F4"
            stroke="#DCDFE4"
          />
          <text
            x={padLeft + CELL_W + (layout.bays_per_row * CELL_W) / 2}
            y={26}
            textAnchor="middle"
            fontSize="11"
            fontWeight="600"
            fill="#44546F"
          >
            OFFICE BUILDING WALKWAY
          </text>

          {/* Near-door temporary accessible overflow bays (placed next to building door, never far perimeter) */}
          {accessibleOverflow.map((bay, idx) => {
            const bx = padLeft + (idx + 2) * CELL_W;
            const by = PAD_TOP;
            const style = BAY_STYLE.accessible;
            const isOccupied = Boolean(occupiedBayIds?.has(bay.id));
            const pat = getPatternUrl("accessible", isOccupied);
            return (
              <g key={bay.id}>
                <title>{`${bay.id} (Temporary Near-Door Accessible)${isOccupied ? " — Occupied" : " — Free"}`}</title>
                <rect
                  x={bx + 2}
                  y={by + 2}
                  width={CELL_W - 4}
                  height={CELL_H - 4}
                  rx={5}
                  fill={style.fill}
                  stroke="#0C66E4"
                  strokeWidth="1.8"
                  strokeDasharray="3 2"
                />
                {pat && (
                  <rect
                    x={bx + 2}
                    y={by + 2}
                    width={CELL_W - 4}
                    height={CELL_H - 4}
                    rx={5}
                    fill={pat}
                  />
                )}
                <text
                  x={bx + CELL_W / 2}
                  y={by + 15}
                  textAnchor="middle"
                  fontSize="8.5"
                  fontWeight="700"
                  fill={isOccupied ? "#FFFFFF" : style.text}
                >
                  {bay.id.replace("OVF-", "")}
                </text>
                <text
                  x={bx + CELL_W / 2}
                  y={by + 29}
                  textAnchor="middle"
                  fontSize="8.5"
                  fontWeight="700"
                  fill={isOccupied ? "#E9F2FF" : style.text}
                >
                  {isOccupied ? "OCC·ACC" : "TMP·ACC"}
                </text>
              </g>
            );
          })}

          {/* Main Entry Driving Spine (col = 0) */}
          <rect
            x={padLeft + 6}
            y={PAD_TOP + CELL_H + 4}
            width={CELL_W - 12}
            height={Math.max(CELL_H, (2 * layout.rows.length - 1) * CELL_H - 8)}
            rx={6}
            fill="#EBECF0"
            stroke="#C1C7D0"
            strokeDasharray="4 4"
          />
          <text
            x={padLeft + CELL_W / 2}
            y={PAD_TOP + layout.rows.length * CELL_H + 14}
            textAnchor="middle"
            fontSize="10"
            fontWeight="700"
            fill="#626F86"
            transform={`rotate(-90 ${padLeft + CELL_W / 2} ${PAD_TOP + layout.rows.length * CELL_H + 14})`}
          >
            ENTRY SPINE
          </text>

          {/* Rows & Aisles */}
          {layout.rows.map((rowName, rIdx) => {
            const aisleY = PAD_TOP + (2 * rIdx + 1) * CELL_H;
            const bayY = PAD_TOP + (2 * rIdx + 2) * CELL_H;
            const isRowClosed = closedRowSet.has(rowName.toLowerCase());

            return (
              <g key={rowName}>
                <text
                  x={padLeft - 10}
                  y={bayY + CELL_H / 2 + 4}
                  textAnchor="end"
                  fontSize="11.5"
                  fontWeight="700"
                  fill={isRowClosed ? "#C9372C" : "#172B4D"}
                >
                  Row {rowName}
                </text>

                <rect
                  x={padLeft + CELL_W}
                  y={aisleY + 6}
                  width={layout.bays_per_row * CELL_W}
                  height={CELL_H - 12}
                  rx={4}
                  fill="#F1F2F4"
                />

                {Array.from({ length: layout.bays_per_row }, (_, i) => i + 1).map((col) => {
                  const ax = padLeft + col * CELL_W;
                  const isBlocked = blockedAisleSet.has(`${rowName.toLowerCase()}:${col}`);
                  const clickable = Boolean(interactive && onAisleClick);
                  return (
                    <g
                      key={`aisle-${rowName}-${col}`}
                      onClick={clickable ? () => onAisleClick?.(rowName, col) : undefined}
                      onKeyDown={clickable ? handleKeyActivate(() => onAisleClick?.(rowName, col)) : undefined}
                      tabIndex={clickable ? 0 : undefined}
                      role={clickable ? "button" : undefined}
                      aria-label={
                        clickable
                          ? `Row ${rowName} aisle column ${col} (${isBlocked ? "blocked" : "open"})`
                          : undefined
                      }
                      className={clickable ? "cursor-pointer" : undefined}
                    >
                      <rect
                        x={ax + 2}
                        y={aisleY + 7}
                        width={CELL_W - 4}
                        height={CELL_H - 14}
                        rx={3}
                        fill={isBlocked ? "#FFF7D6" : "transparent"}
                        stroke={isBlocked ? "#A54800" : "transparent"}
                        strokeWidth={isBlocked ? 1.5 : 0}
                      />
                      {isBlocked && (
                        <text
                          x={ax + CELL_W / 2}
                          y={aisleY + CELL_H / 2 + 3}
                          textAnchor="middle"
                          fontSize="9"
                          fontWeight="800"
                          fill="#A54800"
                        >
                          BLOCK
                        </text>
                      )}
                    </g>
                  );
                })}

                {Array.from({ length: layout.bays_per_row }, (_, i) => i + 1).map((col) => {
                  const bay = bayByKey.get(`${rowName}:${col}`);
                  if (!bay) return null;
                  const bx = padLeft + col * CELL_W;
                  const effectiveType: BayType = isRowClosed ? "closed" : bay.bay_type;
                  const style = BAY_STYLE[effectiveType];
                  const isOccupied = Boolean(occupiedBayIds?.has(bay.id) && effectiveType !== "closed");
                  const isHighlighted = highlightedBayId === bay.id;
                  const isUnreachable = Boolean(unreachableBayIds?.has(bay.id));
                  const isReassigned = Boolean(reassignedBayIds?.has(bay.id));
                  const patternUrl = getPatternUrl(effectiveType, isOccupied);
                  const clickable = Boolean(interactive && onBayClick);

                  return (
                    <g
                      key={bay.id}
                      onClick={clickable ? () => onBayClick?.(bay.id) : undefined}
                      onKeyDown={clickable ? handleKeyActivate(() => onBayClick?.(bay.id)) : undefined}
                      tabIndex={clickable ? 0 : undefined}
                      role={clickable ? "button" : undefined}
                      aria-label={`${bay.id} ${style.label} ${isOccupied ? "occupied" : effectiveType === "closed" ? "closed" : "free"}`}
                      className={clickable ? "cursor-pointer" : undefined}
                    >
                      <title>
                        {`${bay.id} (${style.label})${isOccupied ? " — Occupied" : effectiveType === "closed" ? " — Closed" : " — Free"}${isUnreachable ? " — UNREACHABLE" : ""}`}
                      </title>
                      <rect
                        x={bx + 2}
                        y={bayY + 2}
                        width={CELL_W - 4}
                        height={CELL_H - 4}
                        rx={5}
                        fill={style.fill}
                        stroke={
                          isHighlighted
                            ? "#0C66E4"
                            : isUnreachable
                            ? "#C9372C"
                            : isReassigned
                            ? "#5E4DB2"
                            : style.stroke
                        }
                        strokeWidth={isHighlighted ? 3 : isUnreachable || isReassigned ? 2.2 : 1.2}
                      />
                      {patternUrl && (
                        <rect
                          x={bx + 2}
                          y={bayY + 2}
                          width={CELL_W - 4}
                          height={CELL_H - 4}
                          rx={5}
                          fill={patternUrl}
                        />
                      )}
                      {isHighlighted && (
                        <rect
                          x={bx - 1}
                          y={bayY - 1}
                          width={CELL_W + 2}
                          height={CELL_H + 2}
                          rx={7}
                          fill="none"
                          stroke="#0C66E4"
                          strokeWidth="2.5"
                          strokeDasharray="4 2"
                        />
                      )}
                      <text
                        x={bx + CELL_W / 2}
                        y={bayY + 15}
                        textAnchor="middle"
                        fontSize="10"
                        fontWeight="700"
                        fill={isOccupied ? "#FFFFFF" : style.text}
                      >
                        {bay.id}
                      </text>
                      <text
                        x={bx + CELL_W / 2}
                        y={bayY + 29}
                        textAnchor="middle"
                        fontSize="9"
                        fontWeight="700"
                        fill={isOccupied ? "#E9F2FF" : style.text}
                      >
                        {isUnreachable ? "UNR" : isOccupied ? `OCC·${style.code}` : style.code}
                      </text>
                    </g>
                  );
                })}
              </g>
            );
          })}

          {/* Perimeter Temporary Overflow Zone (wraps cleanly across rows so zero bays are hidden) */}
          {perimeterOverflow.length > 0 && (
            <g>
              <text
                x={padLeft - 10}
                y={PAD_TOP + (2 * layout.rows.length + 1) * CELL_H + CELL_H / 2 + 4}
                textAnchor="end"
                fontSize="11"
                fontWeight="700"
                fill="#5E4DB2"
              >
                Overflow
              </text>
              {perimeterOverflow.map((bay, idx) => {
                const subRow = Math.floor(idx / layout.bays_per_row);
                const subCol = idx % layout.bays_per_row;
                const bx = padLeft + (subCol + 1) * CELL_W;
                const by = PAD_TOP + (2 * layout.rows.length + 1 + subRow) * CELL_H;
                const style = BAY_STYLE[bay.bay_type];
                const isOccupied = Boolean(occupiedBayIds?.has(bay.id));
                const pat = getPatternUrl(bay.bay_type, isOccupied);
                return (
                  <g key={bay.id}>
                    <title>{`${bay.id} (Temporary Overflow ${style.label})${isOccupied ? " — Occupied" : " — Free"}`}</title>
                    <rect
                      x={bx + 2}
                      y={by + 2}
                      width={CELL_W - 4}
                      height={CELL_H - 4}
                      rx={5}
                      fill={style.fill}
                      stroke="#5E4DB2"
                      strokeWidth="1.5"
                      strokeDasharray="3 2"
                    />
                    {pat && (
                      <rect
                        x={bx + 2}
                        y={by + 2}
                        width={CELL_W - 4}
                        height={CELL_H - 4}
                        rx={5}
                        fill={pat}
                      />
                    )}
                    <text
                      x={bx + CELL_W / 2}
                      y={by + 15}
                      textAnchor="middle"
                      fontSize="8.5"
                      fontWeight="700"
                      fill={isOccupied ? "#FFFFFF" : style.text}
                    >
                      {bay.id.replace("OVF-", "")}
                    </text>
                    <text
                      x={bx + CELL_W / 2}
                      y={by + 29}
                      textAnchor="middle"
                      fontSize="8.5"
                      fontWeight="700"
                      fill={isOccupied ? "#E9F2FF" : style.text}
                    >
                      {isOccupied ? `OCC·${style.code}` : `TMP·${style.code}`}
                    </text>
                  </g>
                );
              })}
            </g>
          )}

          {/* Drive Route Overlay (white halo + blue dashed line, non-blocking) */}
          {drivePoints && (
            <g className="pointer-events-none">
              <polyline
                points={drivePoints}
                fill="none"
                stroke="#FFFFFF"
                strokeWidth="6.5"
                strokeOpacity="0.82"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <polyline
                points={drivePoints}
                fill="none"
                stroke="#0C66E4"
                strokeWidth="3.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeDasharray="8 5"
              />
            </g>
          )}

          {/* Walk Route Overlay (white halo + green dotted line along aisle & walkway edge) */}
          {walkPoints && (
            <g className="pointer-events-none">
              <polyline
                points={walkPoints}
                fill="none"
                stroke="#FFFFFF"
                strokeWidth="5.5"
                strokeOpacity="0.85"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <polyline
                points={walkPoints}
                fill="none"
                stroke="#1F845A"
                strokeWidth="3"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeDasharray="3 5"
              />
            </g>
          )}

          {/* Entrance Marker */}
          {layout.entrance && (() => {
            const { cx, cy } = gridToSvg(layout.entrance);
            const clickable = Boolean(interactive && onEntranceClick);
            return (
              <g
                onClick={clickable ? onEntranceClick : undefined}
                onKeyDown={clickable ? handleKeyActivate(onEntranceClick) : undefined}
                tabIndex={clickable ? 0 : undefined}
                role={clickable ? "button" : undefined}
                aria-label="Toggle car park entrance"
                className={clickable ? "cursor-pointer" : undefined}
              >
                <rect
                  x={cx - 24}
                  y={cy - 13}
                  width={48}
                  height={26}
                  rx={6}
                  fill="#0C66E4"
                  stroke="#FFFFFF"
                  strokeWidth="2"
                />
                <text x={cx} y={cy + 4} textAnchor="middle" fontSize="10" fontWeight="800" fill="#FFFFFF">
                  ENTRY
                </text>
              </g>
            );
          })()}

          {/* Building Door Marker */}
          {layout.building_door && (() => {
            const { cx, cy } = gridToSvg(layout.building_door);
            const clickable = Boolean(interactive && onDoorClick);
            return (
              <g
                onClick={clickable ? onDoorClick : undefined}
                onKeyDown={clickable ? handleKeyActivate(onDoorClick) : undefined}
                tabIndex={clickable ? 0 : undefined}
                role={clickable ? "button" : undefined}
                aria-label="Toggle building door"
                className={clickable ? "cursor-pointer" : undefined}
              >
                <rect
                  x={cx - 24}
                  y={cy - 13}
                  width={48}
                  height={26}
                  rx={6}
                  fill="#1F845A"
                  stroke="#FFFFFF"
                  strokeWidth="2"
                />
                <text x={cx} y={cy + 4} textAnchor="middle" fontSize="10" fontWeight="800" fill="#FFFFFF">
                  DOOR
                </text>
              </g>
            );
          })()}
        </svg>
      </div>

      {/* Accessible Legend */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5 bg-[#F7F8F9] border-t border-[#DCDFE4] text-xs text-[#44546F]">
        {(["standard", "accessible", "ev", "visitor", "closed"] as BayType[]).map((t) => {
          const st = BAY_STYLE[t];
          return (
            <span key={t} className="inline-flex items-center gap-1.5">
              <span
                className="inline-flex items-center justify-center rounded px-1.5 py-0.5 text-[10px] font-bold border"
                style={{ backgroundColor: st.fill, borderColor: st.stroke, color: st.text }}
              >
                {st.code}
              </span>
              <span>{st.label}</span>
            </span>
          );
        })}
        <span className="inline-flex items-center gap-1.5">
          <span className="inline-flex items-center justify-center rounded px-1.5 py-0.5 text-[10px] font-bold bg-[#172B4D] text-white">
            OCC
          </span>
          <span>Occupied</span>
        </span>
        {drivePoints && (
          <span className="inline-flex items-center gap-1.5">
            <span className="w-5 border-t-2 border-dashed border-[#0C66E4]" />
            <span>Drive route</span>
          </span>
        )}
        {walkPoints && (
          <span className="inline-flex items-center gap-1.5">
            <span className="w-5 border-t-2 border-dotted border-[#1F845A]" />
            <span>Walk route</span>
          </span>
        )}
      </div>
    </div>
  );
}
