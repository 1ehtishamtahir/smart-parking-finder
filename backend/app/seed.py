from datetime import datetime, timedelta, timezone
import math
import random
from sqlalchemy.orm import Session

from app.auth import hash_password
from app.models import OccupancySnapshot, ParkingLot, Reservation, User
from app.store import realtime_store

# 30 realistic San Francisco parking lots across key neighborhoods
SAN_FRANCISCO_LOTS = [
    ("Union Square Garage", "Union Square", "333 Post St, San Francisco, CA", 37.7880, -122.4075, 220, 7.50, "00:00", "23:59", {"ev": True, "covered": True, "open_24_7": True, "security": True, "accessible": True, "valet": False}, 4.6, "garage"),
    ("Sutter Stockton Garage", "Financial District", "444 Sutter St, San Francisco, CA", 37.7897, -122.4072, 180, 6.50, "00:00", "23:59", {"ev": True, "covered": True, "open_24_7": True, "security": True, "accessible": True, "valet": False}, 4.5, "garage"),
    ("Ellis-O'Farrell Garage", "Union Square", "123 O'Farrell St, San Francisco, CA", 37.7862, -122.4067, 160, 6.00, "06:00", "23:00", {"ev": False, "covered": True, "open_24_7": False, "security": True, "accessible": True, "valet": False}, 4.3, "garage"),
    ("Fifth & Mission Yerba Buena", "SoMa", "833 Mission St, San Francisco, CA", 37.7839, -122.4055, 320, 5.50, "00:00", "23:59", {"ev": True, "covered": True, "open_24_7": True, "security": True, "accessible": True, "valet": False}, 4.7, "modern"),
    ("Moscone Center Garage", "SoMa", "255 3rd St, San Francisco, CA", 37.7832, -122.3999, 210, 6.00, "06:00", "22:00", {"ev": True, "covered": True, "open_24_7": False, "security": True, "accessible": True, "valet": False}, 4.4, "modern"),
    ("Embarcadero Center 4", "Financial District", "4 Embarcadero Center, San Francisco, CA", 37.7946, -122.3965, 240, 8.00, "00:00", "23:59", {"ev": True, "covered": True, "open_24_7": True, "security": True, "accessible": True, "valet": True}, 4.8, "modern"),
    ("Ferry Building Waterfront Lot", "Embarcadero", "1 Ferry Building, San Francisco, CA", 37.7955, -122.3937, 90, 9.00, "06:00", "22:00", {"ev": False, "covered": False, "open_24_7": False, "security": True, "accessible": True, "valet": False}, 4.2, "surface"),
    ("Salesforce Transit Plaza Lot", "Financial District", "425 Mission St, San Francisco, CA", 37.7897, -122.3962, 150, 7.00, "05:30", "23:30", {"ev": True, "covered": True, "open_24_7": False, "security": True, "accessible": True, "valet": False}, 4.6, "modern"),
    ("Rincon Center Garage", "Embarcadero", "121 Spear St, San Francisco, CA", 37.7921, -122.3924, 140, 6.50, "06:00", "22:00", {"ev": True, "covered": True, "open_24_7": False, "security": True, "accessible": True, "valet": False}, 4.5, "garage"),
    ("Civic Center Plaza Garage", "Civic Center", "355 McAllister St, San Francisco, CA", 37.7798, -122.4178, 260, 4.50, "06:00", "23:00", {"ev": True, "covered": True, "open_24_7": False, "security": True, "accessible": True, "valet": False}, 4.3, "garage"),
    ("Performing Arts Garage", "Hayes Valley", "360 Grove St, San Francisco, CA", 37.7782, -122.4224, 130, 5.50, "06:00", "23:30", {"ev": True, "covered": True, "open_24_7": False, "security": True, "accessible": True, "valet": False}, 4.6, "garage"),
    ("Hayes Green Surface Lot", "Hayes Valley", "450 Octavia St, San Francisco, CA", 37.7764, -122.4245, 55, 4.00, "07:00", "22:00", {"ev": False, "covered": False, "open_24_7": False, "security": False, "accessible": True, "valet": False}, 4.1, "surface"),
    ("Mission Bartlett Garage", "Mission District", "3255 21st St, San Francisco, CA", 37.7568, -122.4197, 175, 3.50, "07:00", "23:00", {"ev": True, "covered": True, "open_24_7": False, "security": True, "accessible": True, "valet": False}, 4.4, "garage"),
    ("Valencia Corridor Lot", "Mission District", "780 Valencia St, San Francisco, CA", 37.7604, -122.4216, 65, 4.50, "00:00", "23:59", {"ev": False, "covered": False, "open_24_7": True, "security": True, "accessible": True, "valet": False}, 4.2, "surface"),
    ("Dolores Park Edge Lot", "Mission District", "1900 Church St, San Francisco, CA", 37.7595, -122.4278, 50, 3.00, "06:00", "22:00", {"ev": False, "covered": False, "open_24_7": False, "security": False, "accessible": True, "valet": False}, 4.0, "surface"),
    ("North Beach Vallejo Garage", "North Beach", "766 Vallejo St, San Francisco, CA", 37.7985, -122.4098, 120, 5.00, "07:00", "23:30", {"ev": False, "covered": True, "open_24_7": False, "security": True, "accessible": True, "valet": False}, 4.4, "garage"),
    ("Portsmouth Square Garage", "Chinatown", "733 Kearny St, San Francisco, CA", 37.7944, -122.4048, 200, 4.50, "00:00", "23:59", {"ev": True, "covered": True, "open_24_7": True, "security": True, "accessible": True, "valet": False}, 4.3, "garage"),
    ("Pier 39 Waterfront Garage", "Fisherman's Wharf", "2550 Powell St, San Francisco, CA", 37.8076, -122.4106, 280, 9.50, "00:00", "23:59", {"ev": True, "covered": True, "open_24_7": True, "security": True, "accessible": True, "valet": False}, 4.5, "modern"),
    ("Ghirardelli Square Garage", "Fisherman's Wharf", "900 North Point St, San Francisco, CA", 37.8058, -122.4228, 145, 8.50, "07:00", "23:00", {"ev": True, "covered": True, "open_24_7": False, "security": True, "accessible": True, "valet": True}, 4.6, "garage"),
    ("Lombard Marina Lot", "Marina", "2100 Lombard St, San Francisco, CA", 37.7999, -122.4362, 80, 4.00, "00:00", "23:59", {"ev": True, "covered": False, "open_24_7": True, "security": True, "accessible": True, "valet": False}, 4.2, "surface"),
    ("Chestnut Street Plaza Lot", "Marina", "2240 Chestnut St, San Francisco, CA", 37.8007, -122.4404, 70, 5.00, "07:00", "22:00", {"ev": False, "covered": False, "open_24_7": False, "security": False, "accessible": True, "valet": False}, 4.1, "surface"),
    ("Japantown Peace Plaza Garage", "Japantown", "1610 Geary Blvd, San Francisco, CA", 37.7854, -122.4298, 230, 4.00, "06:00", "23:59", {"ev": True, "covered": True, "open_24_7": False, "security": True, "accessible": True, "valet": False}, 4.5, "garage"),
    ("Fillmore Heritage Garage", "Fillmore", "1310 Fillmore St, San Francisco, CA", 37.7819, -122.4322, 110, 4.50, "06:00", "23:00", {"ev": True, "covered": True, "open_24_7": False, "security": True, "accessible": True, "valet": False}, 4.4, "garage"),
    ("Oracle Park Pier 48 Lot", "Mission Bay", "745 Terry A Francois Blvd, San Francisco, CA", 37.7751, -122.3878, 300, 7.00, "06:00", "23:59", {"ev": True, "covered": False, "open_24_7": False, "security": True, "accessible": True, "valet": False}, 4.5, "surface"),
    ("Chase Center Thrive Garage", "Mission Bay", "1 Warriors Way, San Francisco, CA", 37.7680, -122.3877, 250, 8.00, "00:00", "23:59", {"ev": True, "covered": True, "open_24_7": True, "security": True, "accessible": True, "valet": True}, 4.8, "modern"),
    ("UCSF Mission Bay Garage", "Mission Bay", "1625 Owens St, San Francisco, CA", 37.7676, -122.3938, 190, 5.00, "00:00", "23:59", {"ev": True, "covered": True, "open_24_7": True, "security": True, "accessible": True, "valet": False}, 4.6, "modern"),
    ("Caltrain 4th & King Lot", "SoMa", "700 4th St, San Francisco, CA", 37.7764, -122.3943, 140, 4.50, "00:00", "23:59", {"ev": False, "covered": False, "open_24_7": True, "security": True, "accessible": True, "valet": False}, 4.1, "surface"),
    ("Design District 8th St Lot", "SoMa", "555 8th St, San Francisco, CA", 37.7731, -122.4042, 95, 3.50, "06:00", "21:00", {"ev": True, "covered": False, "open_24_7": False, "security": False, "accessible": True, "valet": False}, 4.2, "surface"),
    ("Nob Hill Masonic Garage", "Nob Hill", "1111 California St, San Francisco, CA", 37.7913, -122.4132, 165, 7.00, "00:00", "23:59", {"ev": True, "covered": True, "open_24_7": True, "security": True, "accessible": True, "valet": True}, 4.7, "garage"),
    ("Polk Gulch Express Lot", "Nob Hill", "1520 Polk St, San Francisco, CA", 37.7908, -122.4209, 60, 4.00, "07:00", "22:00", {"ev": False, "covered": False, "open_24_7": False, "security": True, "accessible": True, "valet": False}, 4.0, "surface"),
]


def rush_hour_occupancy_ratio(hour: int, lot_seed: int) -> float:
    """Realistic urban rush-hour occupancy curve (0.15 to 0.94)."""
    # Morning commute peak around 10-12, evening dining peak around 18-20
    morning_peak = 0.55 * math.exp(-((hour - 11) ** 2) / 14.0)
    evening_peak = 0.42 * math.exp(-((hour - 19) ** 2) / 10.0)
    base = 0.22 + (lot_seed % 5) * 0.04
    ratio = base + morning_peak + evening_peak
    return max(0.10, min(0.95, ratio))


def seed_database(db: Session) -> None:
    """Idempotently seed demo users, 30 SF parking lots, historical snapshots, and live store."""
    driver = db.query(User).filter(User.email == "driver@smartpark.demo").first()
    if not driver:
        driver = User(
            name="Ayesha Khan",
            email="driver@smartpark.demo",
            password_hash=hash_password("demo1234"),
            role="driver",
        )
        db.add(driver)

    operator = db.query(User).filter(User.email == "operator@smartpark.demo").first()
    if not operator:
        operator = User(
            name="Sana Ahmed",
            email="operator@smartpark.demo",
            password_hash=hash_password("demo1234"),
            role="operator",
        )
        db.add(operator)

    db.commit()
    db.refresh(driver)
    db.refresh(operator)

    existing_lots = db.query(ParkingLot).all()
    if not existing_lots:
        rng = random.Random(42)
        now = datetime.now(timezone.utc)
        created_lots: list[ParkingLot] = []

        for idx, item in enumerate(SAN_FRANCISCO_LOTS):
            name, neighborhood, address, lat, lng, total, price, open_t, close_t, amenities, rating, _theme = item
            lot = ParkingLot(
                operator_id=operator.id,
                name=name,
                neighborhood=neighborhood,
                address=address,
                lat=lat,
                lng=lng,
                total_spots=total,
                price_per_hour=price,
                open_time=open_t,
                close_time=close_t,
                amenities=amenities,
                is_active=True,
                rating=rating,
            )
            db.add(lot)
            created_lots.append(lot)

        db.commit()
        for lot in created_lots:
            db.refresh(lot)

        # Seed 24 hours of historical occupancy snapshots per lot for forecast & operator charts
        snapshots: list[OccupancySnapshot] = []
        for idx, lot in enumerate(created_lots):
            for hours_ago in range(24, -1, -1):
                ts = now - timedelta(hours=hours_ago)
                occ_ratio = rush_hour_occupancy_ratio(ts.hour, idx)
                jitter = rng.uniform(-0.07, 0.07)
                # Ensure variety of tiers right now (plenty, filling, almost_full)
                if hours_ago == 0:
                    if idx % 7 == 0:
                        occ_ratio = 0.94  # almost_full
                    elif idx % 3 == 0:
                        occ_ratio = 0.72  # filling
                    else:
                        occ_ratio = 0.38  # plenty
                occ_ratio = max(0.05, min(0.97, occ_ratio + jitter))
                free_spots = max(0, min(lot.total_spots, round(lot.total_spots * (1.0 - occ_ratio))))
                snapshots.append(
                    OccupancySnapshot(
                        lot_id=lot.id,
                        free_spots=free_spots,
                        ts=ts,
                    )
                )

        db.bulk_save_objects(snapshots)

        # Seed 1 past confirmed reservation for the demo driver so My Bookings isn't empty
        sample_lot = created_lots[3]  # Fifth & Mission
        past_res = Reservation(
            user_id=driver.id,
            lot_id=sample_lot.id,
            start_time=now - timedelta(days=1, hours=3),
            end_time=now - timedelta(days=1, hours=1),
            plate="8XYZ412",
            status="confirmed",
            price_total=round(sample_lot.price_per_hour * 2, 2),
            created_at=now - timedelta(days=1, hours=4),
        )
        db.add(past_res)
        db.commit()
        existing_lots = created_lots

    # Hydrate in-memory realtime store from latest snapshots
    for lot in existing_lots:
        latest = (
            db.query(OccupancySnapshot)
            .filter(OccupancySnapshot.lot_id == lot.id)
            .order_by(OccupancySnapshot.ts.desc())
            .first()
        )
        free = latest.free_spots if latest else max(1, lot.total_spots // 2)
        realtime_store.set_lot_state(
            lot_id=lot.id,
            free_spots=free,
            total_spots=lot.total_spots,
            price_per_hour=lot.price_per_hour,
            is_active=lot.is_active,
            last_updated=datetime.now(timezone.utc),
            broadcast=False,
        )

    # Re-hydrate active holds from SQLite after restart (and expire overdue ones)
    now = datetime.now(timezone.utc)
    active_holds = db.query(Reservation).filter(Reservation.status == "held").all()
    expired_any = False
    for hold in active_holds:
        exp = hold.hold_expires_at
        if exp and exp.tzinfo is None:
            exp = exp.replace(tzinfo=timezone.utc)
        if not exp or exp <= now:
            hold.status = "expired"
            realtime_store.adjust_free_spots(hold.lot_id, +1, broadcast=False)
            expired_any = True
        else:
            realtime_store.restore_hold(
                reservation_id=hold.id,
                lot_id=hold.lot_id,
                user_id=hold.user_id,
                expires_at_utc=exp,
            )
    if expired_any:
        db.commit()
