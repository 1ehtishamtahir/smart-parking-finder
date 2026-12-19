import math
from typing import Optional

PRESET_WEIGHTS: dict[str, dict[str, float]] = {
    "balanced": {
        "proximity": 0.30,
        "price": 0.20,
        "availability": 0.30,
        "walk_time": 0.15,
        "amenity": 0.05,
    },
    "closest": {
        "proximity": 0.50,
        "price": 0.10,
        "availability": 0.15,
        "walk_time": 0.20,
        "amenity": 0.05,
    },
    "cheapest": {
        "proximity": 0.15,
        "price": 0.50,
        "availability": 0.20,
        "walk_time": 0.10,
        "amenity": 0.05,
    },
    "safest": {
        "proximity": 0.15,
        "price": 0.10,
        "availability": 0.55,
        "walk_time": 0.10,
        "amenity": 0.10,
    },
}


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Great-circle distance between two coordinates in kilometers."""
    r = 6371.0
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlambda = math.radians(lng2 - lng1)
    a = math.sin(dphi / 2.0) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlambda / 2.0) ** 2
    return r * 2.0 * math.atan2(math.sqrt(a), math.sqrt(1.0 - a))


def estimate_walk_minutes(distance_km: float) -> int:
    # Average urban walking speed ~4.8 km/h (~12.5 min/km)
    return max(1, round(distance_km * 12.5))


def compute_dynamic_price_hint(price: float, free_spots: int, total_spots: int) -> Optional[str]:
    occ_ratio = 1.0 - (free_spots / max(total_spots, 1))
    if occ_ratio >= 0.85:
        return "High demand · peak rate active"
    if price <= 4.50:
        return "Value rate · below area average"
    if occ_ratio <= 0.45:
        return "Off-peak · plenty of spots"
    return None


def compute_recommendation_score(
    *,
    distance_km: float,
    max_radius_km: float,
    price_per_hour: float,
    min_price: float,
    max_price: float,
    free_spots: int,
    total_spots: int,
    amenities: dict,
    requested_amenities: list[str],
    preset: str = "balanced",
) -> tuple[float, str]:
    """
    Spec Section 3.4:
      score = w1*proximity + w2*price + w3*availability_likelihood + w4*walk_time + w5*amenity_match
    Returns (score_0_to_100, plain_language_reason).
    """
    weights = PRESET_WEIGHTS.get(preset, PRESET_WEIGHTS["balanced"])
    walk_mins = estimate_walk_minutes(distance_km)

    proximity_norm = max(0.0, 1.0 - (distance_km / max(max_radius_km, 0.5)))
    price_span = max(max_price - min_price, 1.0)
    price_norm = max(0.0, 1.0 - ((price_per_hour - min_price) / price_span))
    availability_norm = min(1.0, free_spots / max(total_spots, 1))
    # Bonus if absolute spots >= 15 so small lots don't mislead
    if free_spots == 0:
        availability_norm = 0.0
    elif free_spots < 5:
        availability_norm *= 0.6

    walk_norm = max(0.0, 1.0 - (walk_mins / 25.0))

    if requested_amenities:
        matched = sum(1 for a in requested_amenities if amenities.get(a))
        amenity_norm = matched / len(requested_amenities)
    else:
        positive_flags = sum(1 for k in ("ev", "covered", "open_24_7", "security") if amenities.get(k))
        amenity_norm = positive_flags / 4.0

    contributions = {
        "proximity": weights["proximity"] * proximity_norm,
        "price": weights["price"] * price_norm,
        "availability": weights["availability"] * availability_norm,
        "walk_time": weights["walk_time"] * walk_norm,
        "amenity": weights["amenity"] * amenity_norm,
    }
    total_score = round(sum(contributions.values()) * 100.0, 1)

    # Generate plain-language reason from largest weighted contributor (FR-4)
    top_factor = max(contributions, key=contributions.get)
    if free_spots == 0:
        reason = "Currently full — check nearby lots"
    elif top_factor == "price":
        reason = f"Best value (${price_per_hour:.2f}/hr) within {walk_mins} min walk"
    elif top_factor == "availability":
        reason = f"Safest bet · {free_spots} free spots right now"
    elif top_factor in ("proximity", "walk_time"):
        reason = f"Closest option · {walk_mins} min walk ({distance_km:.1f} km)"
    else:
        tags = [lbl for k, lbl in (("ev", "EV"), ("covered", "Covered"), ("open_24_7", "24/7")) if amenities.get(k)]
        tag_str = ", ".join(tags) if tags else "top amenities"
        reason = f"Great amenity match ({tag_str}) · {walk_mins} min walk"

    return total_score, reason
