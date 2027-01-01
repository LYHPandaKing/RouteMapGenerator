#!/usr/bin/env python3
"""Offline tests for fetch_company_snapshots (no network)."""
import json
import os
import sys
import tempfile

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import fetch_company_snapshots as snap


def test_parallel_dict_items():
    items = [{"id": 1}, {"id": 2}]
    assert snap.parallel(items, lambda x: x["id"] * 10) == [10, 20]


def test_write_snapshot_unchanged():
    with tempfile.TemporaryDirectory() as tmp:
        path = os.path.join(tmp, "x.json")
        assert snap.write_snapshot(path, {"a": 1}, "test", {"n": 1})
        first = open(path, encoding="utf-8").read()
        assert not snap.write_snapshot(path, {"a": 1}, "test", {"n": 1})
        assert open(path, encoding="utf-8").read() == first
        assert snap.write_snapshot(path, {"a": 2}, "test", {"n": 1})


def test_gtfs_split_and_noop():
    routes = ("route_id,agency_id,route_short_name,route_long_name\n"
              "r1,CTB,101,堅尼地城 - 觀塘\n"
              "r2,CTB,101,觀塘 - 堅尼地城（特別班次）\n")
    # Pad past the sanity gates with synthetic routes/trips/fares.
    routes += "".join(f"x{i},KMB,{i},甲 - 乙\n" for i in range(1600))
    trips = ("route_id,service_id,trip_id\n"
             "r1,daily,r1-1-0600\nr1,daily,r1-2-0700\n"
             "r2,daily,r2-1-0500\n")
    trips += "".join(f"x{i},daily,x{i}-1-0600\n" for i in range(5100))
    frequencies = "trip_id,start_time,end_time,headway_secs\n"
    calendar = ("service_id,monday,tuesday,wednesday,thursday,friday,"
                "saturday,sunday\n daily,1,1,1,1,1,1,1\n").replace(" ", "")
    fares = "fare_id,price\nr1-1-1-3,10.0\nr1-2-1-3,10.0\n"
    fares += "".join(f"x{i % 1600}-1-1-2,5.0\n" for i in range(510000))
    texts = {"routes.txt": routes, "trips.txt": trips,
             "frequencies.txt": frequencies, "calendar.txt": calendar,
             "fare_attributes.txt": fares}

    class FakeFetch:
        requests = 0

        def text(self, url, **kw):
            if "DATA_LAST_UPDATED_DATE" in url:
                return "2027-01-01"
            return texts[url.rsplit("/", 1)[-1]]

    with tempfile.TemporaryDirectory() as tmp:
        old_assets, old_fetch = snap.ASSETS, snap.FETCH
        snap.ASSETS, snap.FETCH = tmp, FakeFetch()
        try:
            snap.fetch_gtfs()
            doc = json.load(open(os.path.join(tmp, "gtfs", "101.json"),
                                 encoding="utf-8"))
            assert doc["segs"]["r1"] == [1, 2]
            assert doc["segs"]["r2"] == [1]
            assert doc["effectiveDate"] == "1 / 1 / 2027"
            manifest = json.load(open(
                os.path.join(tmp, "gtfs", "manifest.json"),
                encoding="utf-8"))
            assert manifest["counts"]["fareRows"] >= 510000
            # Second run: source hashes match, split files untouched.
            mtime = os.path.getmtime(os.path.join(tmp, "gtfs", "101.json"))
            snap.fetch_gtfs()
            assert os.path.getmtime(
                os.path.join(tmp, "gtfs", "101.json")) == mtime
        finally:
            snap.ASSETS, snap.FETCH = old_assets, old_fetch


if __name__ == "__main__":
    test_parallel_dict_items()
    test_write_snapshot_unchanged()
    test_gtfs_split_and_noop()
    print("company snapshot tests OK")
