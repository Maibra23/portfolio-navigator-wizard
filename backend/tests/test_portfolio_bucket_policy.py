"""Tests for portfolio-bucket regeneration policy.

Regression coverage for the production incident where ``/recommendations/moderate``
took ~58s on *every* request. The ``moderate`` bucket holds 10/12 portfolios with a
healthy TTL, but the request path regenerated whenever the bucket was below the full
12 slots — even though only 3 portfolios are ever served. Two of moderate's variation
slots can never pass validation ("Failed to generate valid portfolio 9 after 5
retries" / "Skipping portfolio slot 12"), so the bucket can never reach 12 and every
request paid for a doomed 58s regeneration.
"""

import pytest

from utils.portfolio_bucket_policy import (
    RECOMMENDATIONS_COUNT,
    should_regenerate_bucket,
)


class TestShouldRegenerateBucket:
    def test_moderate_incident_case_does_not_regenerate(self):
        """The incident: 10/12 stored, 3 serveable -> must NOT regenerate.

        This is the exact production state that caused a 58s response on every
        request to /recommendations/moderate.
        """
        assert should_regenerate_bucket(serveable_count=3, bucket_count=10) is False

    def test_full_bucket_does_not_regenerate(self):
        assert should_regenerate_bucket(serveable_count=3, bucket_count=12) is False

    def test_empty_bucket_regenerates(self):
        """A genuine cold cache must still regenerate."""
        assert should_regenerate_bucket(serveable_count=0, bucket_count=0) is True

    def test_bucket_below_serveable_threshold_regenerates(self):
        """Real expiry down to 2 slots cannot serve 3 -> regenerate."""
        assert should_regenerate_bucket(serveable_count=2, bucket_count=2) is True

    def test_too_few_serveable_regenerates_despite_stored_keys(self):
        """Keys exist but decode/dedup left fewer than 3 usable -> regenerate."""
        assert should_regenerate_bucket(serveable_count=2, bucket_count=10) is True

    def test_exactly_serveable_threshold_does_not_regenerate(self):
        """Boundary: exactly enough to serve a full response."""
        assert should_regenerate_bucket(
            serveable_count=RECOMMENDATIONS_COUNT,
            bucket_count=RECOMMENDATIONS_COUNT,
        ) is False

    @pytest.mark.parametrize("bucket_count", [3, 4, 7, 10, 11, 12])
    def test_never_regenerates_when_serveable_and_at_or_above_threshold(self, bucket_count):
        """Partial buckets at/above the serveable threshold are served as-is.

        Topping a partial bucket back up to 12 is the background
        ``cache_regeneration_supervisor``'s job, never the request path's.
        """
        assert should_regenerate_bucket(serveable_count=3, bucket_count=bucket_count) is False

    def test_recommendations_count_matches_served_response_size(self):
        """The gate must be calibrated to what the endpoint actually serves."""
        assert RECOMMENDATIONS_COUNT == 3
