"""
Charts for the PDF report and the CSV package, drawn from the report model.
Colors match the app's light-theme design tokens: portfolio identities (Current slate, Weights blue,
Market violet), red/green only for gains and losses, a categorical palette for sectors.
Every chart is returned as PNG (300 dpi) and SVG.
"""

import colorsys
import logging
from io import BytesIO
from typing import Any, Dict, List, Optional, Tuple

logger = logging.getLogger(__name__)

try:
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from matplotlib.ticker import FuncFormatter
    MPL_AVAILABLE = True
except ImportError:  # pragma: no cover
    MPL_AVAILABLE = False


def hsl(h: float, s: float, l: float) -> str:
    r, g, b = colorsys.hls_to_rgb(h / 360.0, l / 100.0, s / 100.0)
    return "#{:02x}{:02x}{:02x}".format(round(r * 255), round(g * 255), round(b * 255))


# Light-theme tokens from frontend/src/index.css
C = {
    "fg": hsl(222, 32, 12), "muted": hsl(220, 10, 42), "grid": hsl(220, 14, 88), "axis": hsl(220, 10, 60),
    "primary": hsl(221, 70, 46), "gain": hsl(152, 60, 32), "loss": hsl(0, 68, 46), "warning": hsl(38, 90, 40),
    "info": hsl(210, 80, 44),
    "current": hsl(215, 19, 35), "weights": hsl(221, 70, 46), "market": hsl(262, 83, 58),
}
CATEGORICAL = [hsl(221, 70, 46), hsl(174, 80, 28), hsl(32, 90, 44), hsl(262, 52, 52), hsl(340, 62, 47),
               hsl(199, 80, 37), hsl(84, 55, 33), hsl(12, 70, 48), hsl(290, 40, 45), hsl(215, 14, 46)]
IDENTITY = {"current": (C["current"], "o"), "weights": (C["weights"], "D"), "market": (C["market"], "*")}


def _style():
    matplotlib.rcParams.update({
        "font.family": "DejaVu Sans", "font.size": 7.5, "axes.titlesize": 8.5, "axes.titleweight": "bold",
        "axes.labelsize": 7.5, "xtick.labelsize": 7, "ytick.labelsize": 7,
        "axes.edgecolor": C["axis"], "axes.labelcolor": C["fg"], "xtick.color": C["muted"], "ytick.color": C["muted"],
        "axes.spines.top": False, "axes.spines.right": False, "axes.grid": True, "grid.color": C["grid"],
        "grid.linewidth": 0.6, "legend.frameon": False, "legend.fontsize": 7, "svg.fonttype": "none",
        "savefig.dpi": 300, "figure.dpi": 100,
    })


def _out(fig) -> Dict[str, bytes]:
    png, svg = BytesIO(), BytesIO()
    fig.savefig(png, format="png", dpi=300, bbox_inches="tight", facecolor="white")
    fig.savefig(svg, format="svg", bbox_inches="tight", facecolor="white")
    plt.close(fig)
    return {"png": png.getvalue(), "svg": svg.getvalue()}


def _pct_axis(ax, axis: str = "y", decimals: int = 0):
    f = FuncFormatter(lambda v, _: f"{v * 100:.{decimals}f}%")
    (ax.yaxis if axis == "y" else ax.xaxis).set_major_formatter(f)


def _sek_axis(ax):
    def f(v, _):
        if abs(v) >= 1e6:
            return f"{v / 1e6:.1f}M"
        if abs(v) >= 1e3:
            return f"{v / 1e3:.0f}k"
        return f"{v:.0f}"
    ax.yaxis.set_major_formatter(FuncFormatter(f))


def sector_chart(model: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    sectors = model.get("sectors") or []
    if not sectors:
        return None
    _style()
    labels = [s for s, _ in sectors][::-1]
    vals = [w for _, w in sectors][::-1]
    fig, ax = plt.subplots(figsize=(6.2, 0.45 * len(labels) + 0.9))
    colors = [CATEGORICAL[i % len(CATEGORICAL)] for i in range(len(labels))][::-1]
    bars = ax.barh(labels, vals, color=colors, height=0.6)
    ax.axvline(0.40, color=C["warning"], linestyle="--", linewidth=0.9)
    ax.text(0.405, len(labels) - 0.5, "40% concentration guide", color=C["warning"], fontsize=7, va="top")
    for b, v in zip(bars, vals):
        ax.text(b.get_width() + 0.01, b.get_y() + b.get_height() / 2, f"{v * 100:.0f}%", va="center", fontsize=8, color=C["fg"])
    ax.set_xlim(0, max(1.0, max(vals) + 0.12))
    _pct_axis(ax, "x")
    ax.grid(axis="y", visible=False)
    ax.set_title("Sector allocation", loc="left")
    return {"key": "sector_allocation", "title": "Sector allocation", **_out(fig)}


def frontier_chart(model: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    opt = model.get("optimization")
    if not opt or not opt.get("rows"):
        return None
    _style()
    fig, ax = plt.subplots(figsize=(6.2, 3.6))
    if opt.get("random"):
        ax.scatter([r for r, _ in opt["random"]], [e for _, e in opt["random"]], s=6, color=C["axis"], alpha=0.35,
                   label="Random portfolios", linewidths=0)
    if opt.get("frontier"):
        pts = sorted(opt["frontier"])
        ax.plot([r for r, _ in pts], [e for _, e in pts], color=C["fg"], linewidth=1.6, label="Efficient frontier")
    for row in opt["rows"]:
        if row["volatility"] is None or row["expected_return"] is None:
            continue
        color, marker = IDENTITY[row["key"]]
        ax.scatter([row["volatility"]], [row["expected_return"]], s=150 if marker == "*" else 70, color=color,
                   marker=marker, edgecolors="white", linewidths=1.2, zorder=5,
                   label=row["label"] + (" (in this report)" if row["selected"] else ""))
    _pct_axis(ax, "x")
    _pct_axis(ax, "y")
    ax.set_xlabel("Volatility (risk)")
    ax.set_ylabel("Expected return")
    ax.set_title("Risk and return of the three portfolios", loc="left")
    ax.legend(loc="lower right")
    return {"key": "efficient_frontier", "title": "Efficient frontier", **_out(fig)}


def projection_chart(model: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    proj = model.get("projection")
    if not proj:
        return None
    _style()
    fig, ax = plt.subplots(figsize=(6.2, 3.3))
    capital = model.get("capital") or 0
    mon = proj.get("monthly") or {}
    if mon.get("p50"):
        t = proj.get("monthly_points") or [i / 12 for i in range(len(mon["p50"]))]
        n = min(len(t), len(mon["p50"]))
        t = t[:n]
        if mon.get("p5") and mon.get("p95"):
            ax.fill_between(t, mon["p5"][:n], mon["p95"][:n], color=C["info"], alpha=0.12, linewidth=0, label="5th–95th percentile")
        if mon.get("p25") and mon.get("p75"):
            ax.fill_between(t, mon["p25"][:n], mon["p75"][:n], color=C["info"], alpha=0.28, linewidth=0, label="25th–75th percentile")
        ax.plot(t, mon["p50"][:n], color=C["info"], linewidth=1.8, label="Median")
    else:
        y = proj["years"]
        ax.plot(y, proj["pct"]["p75"], color=C["gain"], label="75th percentile (approx.)")
        ax.plot(y, proj["pct"]["p50"], color=C["info"], label="Median")
        ax.plot(y, proj["pct"]["p25"], color=C["warning"], label="25th percentile (approx.)")
    if capital:
        ax.axhline(capital, color=C["muted"], linestyle="--", linewidth=0.9, label="Amount invested")
    ax.set_xlabel("Years")
    ax.set_ylabel("Value (SEK)")
    ax.set_xticks(range(0, 6))
    _sek_axis(ax)
    ax.set_title("Five-year projection, net of tax and costs", loc="left")
    ax.legend(loc="upper left")
    return {"key": "five_year_projection", "title": "Five-year projection", **_out(fig)}


def stress_charts(model: Dict[str, Any]) -> List[Dict[str, Any]]:
    stress = model.get("stress") or {}
    out = []
    scen = [s for s in stress.get("scenarios") or [] if s.get("max_drawdown") is not None]
    if scen:
        _style()
        fig, ax = plt.subplots(figsize=(6.2, 0.6 * len(scen) + 1.0))
        labels = [s["label"] for s in scen][::-1]
        vals = [s["max_drawdown"] for s in scen][::-1]
        bars = ax.barh(labels, vals, color=C["loss"], height=0.5)
        for b, v in zip(bars, vals):
            ax.text(v - 0.01, b.get_y() + b.get_height() / 2, f"−{abs(v) * 100:.1f}%", va="center", ha="right",
                    fontsize=8, color=C["fg"])
        ax.set_xlim(min(vals) * 1.35, 0)
        _pct_axis(ax, "x")
        ax.grid(axis="y", visible=False)
        ax.set_title("Largest peak-to-trough fall (max drawdown)", loc="left")
        out.append({"key": "stress_max_drawdown", "title": "Max drawdown by scenario", **_out(fig)})
    for s in stress.get("scenarios") or []:
        series = s.get("series") or []
        if len(series) < 3:
            continue
        _style()
        base = series[0][1] or 1.0
        months = [m for m, _ in series]
        vals = [v / base * 100 for _, v in series]
        fig, ax = plt.subplots(figsize=(6.2, 2.6))
        ax.plot(range(len(vals)), vals, color=C["info"], linewidth=1.8)
        ax.axhline(100, color=C["muted"], linestyle="--", linewidth=0.9)
        lo = min(range(len(vals)), key=lambda i: vals[i])
        ax.scatter([lo], [vals[lo]], color=C["loss"], zorder=5, s=24)
        ax.annotate(f"Low {vals[lo]:.0f} ({months[lo]})", (lo, vals[lo]), textcoords="offset points", xytext=(6, -12),
                    fontsize=7, color=C["loss"])
        step = max(1, -(-len(months) // 7))  # at most ~7 labels, never overlapping
        ax.set_xticks(range(0, len(months), step))
        ax.set_xticklabels([months[i] for i in range(0, len(months), step)], rotation=0)
        ax.set_ylabel("Value (start = 100)")
        ax.set_title(f"{s['label']}: portfolio value", loc="left")
        out.append({"key": f"stress_{s['key']}", "title": f"{s['label']}: portfolio value", **_out(fig)})
    return out


def all_charts(model: Dict[str, Any]) -> List[Dict[str, Any]]:
    """Every chart in report order. Failures are logged and skipped, never fatal."""
    if not MPL_AVAILABLE:
        return []
    charts = []
    for fn in (sector_chart, frontier_chart, projection_chart):
        try:
            c = fn(model)
            if c:
                charts.append(c)
        except Exception as e:  # pragma: no cover
            logger.warning("Chart %s failed: %s", fn.__name__, e)
            plt.close("all")
    try:
        charts.extend(stress_charts(model))
    except Exception as e:  # pragma: no cover
        logger.warning("Stress charts failed: %s", e)
        plt.close("all")
    return charts
