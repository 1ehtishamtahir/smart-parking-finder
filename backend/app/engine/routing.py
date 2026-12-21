from __future__ import annotations

from collections import deque

from app.engine.models import Bay, BayRoute, GridPoint, SiteLayout, ValidationResult

CELL_METERS = 3


def row_aisle_y(row_index: int) -> int:
    return 2 * row_index + 1


def row_bay_y(row_index: int) -> int:
    return 2 * row_index + 2


def _build_drivable_bfs(layout: SiteLayout) -> dict[tuple[int, int], list[GridPoint]]:
    """Run BFS from layout.entrance over the west entry spine and unblocked row aisles."""
    if layout.entrance is None:
        return {}

    row_to_idx = {r.lower(): idx for idx, r in enumerate(layout.rows)}
    max_y = 2 * len(layout.rows)
    blocked_cells: set[tuple[int, int]] = set()
    for block in layout.blocked_aisles:
        key = block.row.strip().lower()
        if key in row_to_idx:
            blocked_cells.add((block.col, row_aisle_y(row_to_idx[key])))

    drivable: set[tuple[int, int]] = set()
    # Main vertical entry spine at x = 0 from y = 1..max_y-1
    for y in range(1, max_y):
        drivable.add((0, y))
    # Horizontal row aisles at y = 2*r + 1 for col = 1..bays_per_row
    for r_idx in range(len(layout.rows)):
        ay = row_aisle_y(r_idx)
        for col in range(1, layout.bays_per_row + 1):
            if (col, ay) not in blocked_cells:
                drivable.add((col, ay))

    start = (layout.entrance.x, layout.entrance.y)
    # Snap entrance into drivable graph if placed on perimeter edge
    drivable.add(start)

    paths: dict[tuple[int, int], list[GridPoint]] = {start: [GridPoint(x=start[0], y=start[1])]}
    queue: deque[tuple[int, int]] = deque([start])

    while queue:
        cx, cy = queue.popleft()
        cur_path = paths[(cx, cy)]
        for nx, ny in ((cx + 1, cy), (cx - 1, cy), (cx, cy + 1), (cx, cy - 1)):
            if (nx, ny) in drivable and (nx, ny) not in paths:
                paths[(nx, ny)] = cur_path + [GridPoint(x=nx, y=ny)]
                queue.append((nx, ny))

    return paths


def validate_site(layout: SiteLayout) -> ValidationResult:
    errors: list[str] = []
    unreachable: list[str] = []

    if layout.entrance is None:
        errors.append("Missing entrance: place an entrance before saving or running a simulation.")
    if layout.building_door is None:
        errors.append("Missing building door: place a building door before saving or running a simulation.")

    open_bays = [b for b in layout.bays if b.bay_type != "closed"]
    if not open_bays:
        errors.append("No open bays: at least one non-closed bay is required.")

    if layout.entrance is not None:
        row_to_idx = {r: idx for idx, r in enumerate(layout.rows)}
        aisle_paths = _build_drivable_bfs(layout)
        for bay in open_bays:
            r_idx = row_to_idx.get(bay.row)
            if r_idx is None:
                unreachable.append(bay.id)
                continue
            adj_aisle = (bay.col, row_aisle_y(r_idx))
            if adj_aisle not in aisle_paths:
                unreachable.append(bay.id)

    if unreachable:
        unreachable_sorted = sorted(unreachable)
        preview = ", ".join(unreachable_sorted[:8])
        suffix = f" (+{len(unreachable_sorted) - 8} more)" if len(unreachable_sorted) > 8 else ""
        errors.append(
            f"Unreachable bays detected ({len(unreachable_sorted)}): {preview}{suffix}. "
            "Clear the blocking aisle obstruction or mark those bays closed."
        )
        unreachable = unreachable_sorted

    return ValidationResult(valid=len(errors) == 0, errors=errors, unreachable_bays=unreachable)


def compute_bay_routes(
    layout: SiteLayout,
    extra_bays: list[Bay] | None = None,
) -> dict[str, BayRoute]:
    if layout.entrance is None or layout.building_door is None:
        return {}

    row_to_idx = {r: idx for idx, r in enumerate(layout.rows)}
    aisle_paths = _build_drivable_bfs(layout)
    door = layout.building_door
    routes: dict[str, BayRoute] = {}

    for bay in layout.bays:
        r_idx = row_to_idx.get(bay.row)
        if r_idx is None:
            continue
        adj = (bay.col, row_aisle_y(r_idx))
        if adj not in aisle_paths:
            continue
        bay_pt = GridPoint(x=bay.col, y=row_bay_y(r_idx))
        drive_path = aisle_paths[adj] + [bay_pt]
        drive_dist = (len(drive_path) - 1) * CELL_METERS

        # Pedestrian walk from bay -> vertical to door.y -> horizontal to door.x
        walk_path = [bay_pt]
        if bay_pt.y != door.y:
            walk_path.append(GridPoint(x=bay_pt.x, y=door.y))
        if bay_pt.x != door.x:
            walk_path.append(GridPoint(x=door.x, y=door.y))
        walk_dist = (abs(bay_pt.x - door.x) + abs(bay_pt.y - door.y)) * CELL_METERS

        routes[bay.id] = BayRoute(
            bay_id=bay.id,
            drive_distance_m=drive_dist,
            walk_distance_m=walk_dist,
            total_distance_m=drive_dist + walk_dist,
            drive_path=drive_path,
            walk_path=walk_path,
        )

    # Extra temporary overflow bays (assigned deterministic overflow coordinates)
    if extra_bays:
        overflow_y = 2 * len(layout.rows) + 2
        for idx, bay in enumerate(extra_bays, start=1):
            if bay.bay_type == "accessible":
                # Near-door temporary accessible drop-off zone
                bay_pt = GridPoint(x=min(layout.bays_per_row, idx + 1), y=0)
                drive_path = [layout.entrance, GridPoint(x=0, y=0), bay_pt]
                drive_dist = (abs(layout.entrance.x - 0) + abs(layout.entrance.y - 0) + bay_pt.x) * CELL_METERS
                walk_path = [bay_pt, door]
                walk_dist = (abs(bay_pt.x - door.x) + abs(bay_pt.y - door.y)) * CELL_METERS
            else:
                bay_pt = GridPoint(x=min(layout.bays_per_row, idx), y=overflow_y)
                drive_path = [layout.entrance, GridPoint(x=0, y=overflow_y), bay_pt]
                drive_dist = (
                    abs(layout.entrance.x - 0) + abs(layout.entrance.y - overflow_y) + bay_pt.x
                ) * CELL_METERS
                walk_path = [bay_pt, GridPoint(x=bay_pt.x, y=door.y), door]
                walk_dist = (abs(bay_pt.x - door.x) + abs(bay_pt.y - door.y)) * CELL_METERS

            routes[bay.id] = BayRoute(
                bay_id=bay.id,
                drive_distance_m=drive_dist,
                walk_distance_m=walk_dist,
                total_distance_m=drive_dist + walk_dist,
                drive_path=drive_path,
                walk_path=walk_path,
            )

    return routes
