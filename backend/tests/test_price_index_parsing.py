"""Tests for vectorised ISO-8601 parsing of cached price-series indexes.

Cached price payloads (``ticker_data:prices:*``) are gzipped JSON objects whose
keys are date strings. ``_load_from_cache`` used to convert those keys to a
``DatetimeIndex`` one element at a time (``normalize_timestamp`` +
``pd.to_datetime`` per row), costing ~0.5s of CPU per ticker for a 240-point
series. On a shared vCPU that turned ``/two-asset-analysis`` into a 60-110s
request.

``try_parse_iso_datetime_index`` is the fast path: it parses the whole index in
one vectorised call when *every* entry is an unambiguous ISO-8601 date string,
and returns ``None`` otherwise so the caller keeps the original per-element
behaviour. Returning ``None`` matters most for epoch timestamps: pandas reads a
bare integer as *nanoseconds*, which silently yields 1970 dates, whereas
``normalize_timestamp`` correctly reads seconds/milliseconds.
"""

import pandas as pd
import pytest

from utils.timestamp_utils import try_parse_iso_datetime_index


class TestIsoFastPath:
    """Indexes the fast path is allowed to handle."""

    def test_parses_iso_datetime_strings(self):
        result = try_parse_iso_datetime_index(
            pd.Index(["2006-08-01 00:00:00", "2006-09-01 00:00:00"])
        )
        assert result is not None
        assert list(result) == [pd.Timestamp("2006-08-01"), pd.Timestamp("2006-09-01")]

    def test_parses_date_only_strings(self):
        result = try_parse_iso_datetime_index(pd.Index(["2006-08-01", "2026-06-01"]))
        assert result is not None
        assert list(result) == [pd.Timestamp("2006-08-01"), pd.Timestamp("2026-06-01")]

    def test_parses_mixed_iso_variants_in_one_index(self):
        result = try_parse_iso_datetime_index(
            pd.Index(["2020-01-31", "2020-02-29 00:00:00", "2020-03-31T00:00:00"])
        )
        assert result is not None
        assert list(result) == [
            pd.Timestamp("2020-01-31"),
            pd.Timestamp("2020-02-29"),
            pd.Timestamp("2020-03-31"),
        ]

    def test_returns_a_datetime_index(self):
        result = try_parse_iso_datetime_index(pd.Index(["2020-01-31", "2020-02-29"]))
        assert isinstance(result, pd.DatetimeIndex)


class TestFallbackToPerElementPath:
    """Indexes the fast path must refuse, so the caller keeps exact old behaviour."""

    def test_rejects_integer_epoch_seconds(self):
        # pandas would read these as nanoseconds -> 1970. normalize_timestamp must win.
        assert try_parse_iso_datetime_index(pd.Index([1136073600, 1138752000])) is None

    def test_rejects_integer_epoch_milliseconds(self):
        assert (
            try_parse_iso_datetime_index(pd.Index([1136073600000, 1138752000000]))
            is None
        )

    def test_rejects_string_epoch_seconds(self):
        assert try_parse_iso_datetime_index(pd.Index(["1136073600", "1138752000"])) is None

    def test_rejects_python_datetime_reprs(self):
        assert (
            try_parse_iso_datetime_index(
                pd.Index(["datetime.datetime(2020, 1, 31, 0, 0)"])
            )
            is None
        )

    def test_rejects_empty_index(self):
        assert try_parse_iso_datetime_index(pd.Index([])) is None

    def test_rejects_index_with_one_unparseable_entry(self):
        assert (
            try_parse_iso_datetime_index(pd.Index(["2020-01-31", "not-a-date"])) is None
        )

    def test_rejects_index_with_impossible_iso_date(self):
        # Shaped like ISO but not a real day - must not become NaT silently.
        assert try_parse_iso_datetime_index(pd.Index(["2020-01-31", "2020-02-31"])) is None


class TestMatchesPerElementReference:
    """Fast path output must equal the per-element path it replaces."""

    @pytest.mark.parametrize(
        "dates",
        [
            ["2006-08-01 00:00:00", "2006-09-01 00:00:00", "2006-10-01 00:00:00"],
            ["2006-08-01", "2006-09-01", "2006-10-01"],
        ],
    )
    def test_equals_normalize_timestamp_results(self, dates):
        from utils.timestamp_utils import normalize_timestamp

        reference = pd.DatetimeIndex(
            [pd.to_datetime(normalize_timestamp(d)) for d in dates]
        )
        result = try_parse_iso_datetime_index(pd.Index(dates))

        assert result is not None
        assert result.equals(reference)

    def test_handles_a_full_240_point_monthly_series(self):
        dates = pd.date_range("2006-08-01", periods=240, freq="MS").strftime(
            "%Y-%m-%d %H:%M:%S"
        ).tolist()

        result = try_parse_iso_datetime_index(pd.Index(dates))

        assert result is not None
        assert len(result) == 240
        assert result[0] == pd.Timestamp("2006-08-01")
        assert result[-1] == pd.Timestamp("2026-07-01")


class TestNeverDegradesToCacheMiss:
    """The fast path must never turn a cache *hit* into a cache *miss*.

    ``get_monthly_data`` treats ``_load_from_cache() is None`` as "not cached"
    and falls through to a live Yahoo fetch. If the fast path could return
    ``None`` where the old per-element loop returned data, deploying this would
    trigger a refetch storm across the whole ticker universe. It cannot: the
    fast path either returns a parsed index, or returns ``None`` and hands over
    to the original loop untouched.
    """

    @pytest.mark.parametrize(
        "index_values",
        [
            ["2006-08-01 00:00:00", "2006-09-01 00:00:00"],   # real format A
            ["2006-08-01", "2006-09-01"],                      # real format B
            ["2020-01-31", "2020-02-29 00:00:00"],             # mixed
            [1136073600, 1138752000],                          # epoch seconds
            [1136073600000, 1138752000000],                    # epoch millis
            ["1136073600", "1138752000"],                      # epoch as string
            ["datetime.datetime(2020, 1, 31, 0, 0)"],          # python repr
            ["not-a-date"],                                    # garbage
            [],                                                # empty
        ],
    )
    def test_fast_path_result_is_either_none_or_a_valid_index(self, index_values):
        result = try_parse_iso_datetime_index(pd.Index(index_values))

        if result is not None:
            # A non-None result must be complete and usable - never partial,
            # never NaT-padded, or downstream analytics would silently skew.
            assert isinstance(result, pd.DatetimeIndex)
            assert len(result) == len(index_values)
            assert not result.isna().any()

    def test_accepting_an_index_never_depends_on_hidden_state(self):
        # Same input must give the same verdict every time - no caching, no
        # global format inference leaking between tickers.
        values = pd.Index(["2006-08-01 00:00:00", "2006-09-01 00:00:00"])
        first = try_parse_iso_datetime_index(values)
        try_parse_iso_datetime_index(pd.Index([1136073600]))  # exotic in between
        second = try_parse_iso_datetime_index(values)

        assert first is not None and second is not None
        assert first.equals(second)
