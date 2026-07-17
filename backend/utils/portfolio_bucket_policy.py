"""Portfolio-bucket regeneration policy for the recommendations request path.

This module isolates the decision of *when a request must pay for portfolio
regeneration* so it can be unit-tested independently of the FastAPI router.

Background
----------
Portfolio buckets live under ``portfolio_bucket:<risk_profile>:<slot>`` keys, each
written with a TTL immediately after generation. A bucket holds up to
``RedisPortfolioManager.PORTFOLIOS_PER_PROFILE`` (12) slots, but the
``/recommendations/{risk_profile}`` endpoint only ever serves
``RECOMMENDATIONS_COUNT`` (3) of them.

A production incident occurred where every request to ``/recommendations/moderate``
took ~58s. The bucket was *not* broken: Redis held 10/12 moderate portfolios with a
healthy ~154h TTL. The old gate regenerated whenever ``bucket_count`` was below the
full 12 slots::

    if (not portfolios or len(portfolios) < 3) or (bucket_count < PORTFOLIOS_PER_PROFILE):

Moderate's risk/return band is the tightest of the five profiles (it must clear
conservative's return floor *and* stay under aggressive's risk ceiling), so two of its
twelve deterministic variation slots can never pass validation — the generator logs
"Failed to generate valid portfolio 9 after 5 retries" and "Skipping portfolio slot
12". The bucket therefore can never reach 12, the gate fired on every request, and
each request paid for a regeneration that was guaranteed not to close the gap.

The fix: gate on *what the endpoint actually serves*, not on a full bucket. Topping a
partial bucket back up to 12 is the background ``cache_regeneration_supervisor``'s
job, and must never block a request.
"""

#: Number of portfolios returned by ``/recommendations/{risk_profile}``.
#: The regeneration gate is calibrated to this — a bucket that can serve a full
#: response is healthy, even if some slots are absent.
RECOMMENDATIONS_COUNT = 3


def should_regenerate_bucket(serveable_count: int, bucket_count: int) -> bool:
    """Return True when a request must regenerate the portfolio bucket.

    Args:
        serveable_count: Number of usable portfolios actually retrieved from Redis
            (after decode and deduplication).
        bucket_count: Number of ``portfolio_bucket:<profile>:<slot>`` keys present.

    Returns:
        True only when the bucket cannot serve a full recommendations response.

    Note:
        This intentionally does *not* regenerate a partial-but-serveable bucket.
        Requiring a full 12/12 to skip regeneration is what made an unfillable
        10/12 bucket re-run a ~58s generation on every request.
    """
    if serveable_count < RECOMMENDATIONS_COUNT:
        return True
    return bucket_count < RECOMMENDATIONS_COUNT
