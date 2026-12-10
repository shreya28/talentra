"""
Statistics behind workforce intelligence (AI-09). Pure functions, no database.

Everything here is deliberately simple and explainable: Wilson intervals for rates, a level or a
linear trend for forecasts, a rolling-origin backtest against a naive baseline, and a level-shift
check for drift. A forecast is only produced when there is enough history and the data is dense
enough; otherwise the caller gets a data-availability state and the reason, never a made-up number.
"""

from dataclasses import dataclass, field
from math import sqrt
from statistics import fmean, median

MIN_WEEKS = 26          # complete weeks of history before a weekly forecast is attempted
MIN_MONTHS = 12         # complete months before a monthly (skill demand) forecast is attempted
MIN_MEAN_PER_PERIOD = 3.0  # below this the counts are too sparse to forecast
BACKTEST_PERIODS = 8    # one-step-ahead forecasts scored at the end of the history
DRIFT_RECENT = 8        # recent periods compared with the rest for a level shift
DRIFT_Z = 3.0           # Poisson z-score that counts as a level shift
TREND_ADVANTAGE = 0.9   # a trend must cut backtest error by 10% to be preferred over the level
MIN_RATE_SAMPLE = 30    # resolved applications before a progression rate is shown


def wilson(k: int, n: int, z: float = 1.96) -> tuple[float, float] | None:
    """95% Wilson score interval for a proportion; None when there is nothing to estimate."""
    if n <= 0:
        return None
    p = k / n
    d = 1 + z * z / n
    centre = (p + z * z / (2 * n)) / d
    half = z * sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d
    return max(0.0, centre - half), min(1.0, centre + half)


def rate(k: int, n: int, min_n: int = MIN_RATE_SAMPLE) -> dict:
    """A rate with its interval, or an explicit 'not enough data' when the sample is small."""
    interval = wilson(k, n)
    enough = n >= min_n
    return {"numerator": k, "denominator": n, "rate": round(k / n, 4) if n else None,
            "low": round(interval[0], 4) if interval and enough else None,
            "high": round(interval[1], 4) if interval and enough else None,
            "enough": enough}


def median_or_none(values: list[float]) -> float | None:
    return round(median(values), 1) if values else None


# ------------------------------------------------------------------------------------- forecasting
def _fit_trend(y: list[float]) -> tuple[float, float]:
    """Ordinary least squares on t = 0..n-1; returns (intercept, slope)."""
    n = len(y)
    t_mean = (n - 1) / 2
    y_mean = fmean(y)
    sxx = sum((t - t_mean) ** 2 for t in range(n))
    slope = sum((t - t_mean) * (v - y_mean) for t, v in enumerate(y)) / sxx if sxx else 0.0
    return y_mean - slope * t_mean, slope


def predict(method: str, history: list[float], steps: int) -> list[float]:
    """Point forecasts for the next `steps` periods. Counts never go below zero."""
    if method == "level":
        level = fmean(history[-DRIFT_RECENT:])
        return [max(0.0, level)] * steps
    if method == "trend":
        a, b = _fit_trend(history)
        n = len(history)
        return [max(0.0, a + b * (n + h)) for h in range(steps)]
    raise ValueError(method)


def backtest(method: str, y: list[float], periods: int = BACKTEST_PERIODS) -> list[float]:
    """One-step-ahead errors (actual - forecast) over the last `periods` points, refitting each time."""
    errors = []
    for cut in range(len(y) - periods, len(y)):
        errors.append(y[cut] - predict(method, y[:cut], 1)[0])
    return errors


def _mae(errors: list[float]) -> float:
    return fmean(abs(e) for e in errors)


def level_shift(y: list[float], recent: int = DRIFT_RECENT, z_limit: float = DRIFT_Z) -> dict:
    """Compares the recent mean with the earlier mean (Poisson approximation). A shift means the
    history before it describes a different situation, so forecasts deserve less trust."""
    before, after = y[:-recent], y[-recent:]
    if len(before) < recent:
        return {"checked": False, "shift": False}
    m0, m1 = fmean(before), fmean(after)
    se = sqrt(max(m0, 0.5) / recent)
    z = (m1 - m0) / se
    return {"checked": True, "shift": abs(z) >= z_limit, "earlierMean": round(m0, 2), "recentMean": round(m1, 2),
            "z": round(z, 2)}


@dataclass
class Forecast:
    state: str                       # available | insufficient_history | too_sparse
    reason: str
    periods_available: int
    periods_required: int
    method: str | None = None
    points: list[dict] = field(default_factory=list)
    backtest: dict | None = None
    drift: dict | None = None

    def json(self) -> dict:
        return {"state": self.state, "reason": self.reason, "periodsAvailable": self.periods_available,
                "periodsRequired": self.periods_required, "method": self.method, "points": self.points,
                "backtest": self.backtest, "drift": self.drift}


def forecast(y: list[float], labels_ahead: list[str], *, min_periods: int, unit: str) -> Forecast:
    """
    Forecasts the next len(labels_ahead) periods of a count series of complete periods.

    Two candidate models (recent level, linear trend) and a naive baseline (last value) are scored
    by one-step-ahead backtest. The level is used unless the trend is clearly more accurate; if neither beats the naive
    baseline the forecast is still shown but marked as no better than repeating the last value.
    The interval is the 10th-90th percentile spread of backtest errors (an empirical 80% band).
    """
    n = len(y)
    if n < min_periods:
        return Forecast("insufficient_history",
                        f"{n} complete {unit}s of history; at least {min_periods} are needed before a forecast is meaningful.",
                        n, min_periods)
    if fmean(y) < MIN_MEAN_PER_PERIOD:
        return Forecast("too_sparse",
                        f"An average of {fmean(y):.1f} per {unit} is too few to forecast reliably "
                        f"(at least {MIN_MEAN_PER_PERIOD:g} needed).", n, min_periods)
    scores = {m: _mae(backtest(m, y)) for m in ("level", "trend")}
    naive = _mae([y[i] - y[i - 1] for i in range(n - BACKTEST_PERIODS, n)])
    # Prefer the simpler model: a trend is used only when it is clearly (10%) more accurate.
    method = "trend" if scores["trend"] < TREND_ADVANTAGE * scores["level"] else "level"
    errors = sorted(backtest(method, y))
    lo_err, hi_err = errors[max(0, round(0.1 * (len(errors) - 1)))], errors[min(len(errors) - 1, round(0.9 * (len(errors) - 1)))]
    points = [{"period": label, "value": round(v, 1), "low": round(max(0.0, v + lo_err), 1), "high": round(max(0.0, v + hi_err), 1)}
              for label, v in zip(labels_ahead, predict(method, y, len(labels_ahead)), strict=True)]
    return Forecast("available", "Enough history to forecast.", n, min_periods, method, points,
                    {"periods": BACKTEST_PERIODS, "mae": round(scores[method], 2), "naiveMae": round(naive, 2),
                     "beatsNaive": scores[method] < naive},
                    level_shift(y))


def trend_direction(earlier: int, recent: int, min_total: int = 6) -> str:
    """Observed change between two equal windows. 'insufficient' when the counts are too small to say."""
    if earlier + recent < min_total:
        return "insufficient"
    # Two-sided Poisson comparison of two counts (conditional binomial, normal approximation).
    n = earlier + recent
    z = (recent - n / 2) / sqrt(n / 4)
    if z >= 1.96:
        return "rising"
    if z <= -1.96:
        return "falling"
    return "steady"
