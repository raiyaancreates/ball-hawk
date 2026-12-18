"""Train and evaluate Gridiron Lab's completion model on nflverse play-by-play.

Usage:
  python tools/train/completion.py DATA_DIR SIM_THROWS_CSV OUT_DIR [CALIBRATED_SIM_THROWS_CSV]

DATA_DIR holds play_by_play parquet files from github.com/nflverse/nflverse-data
(releases/pbp, CC-BY-4.0) named pbp_<season>.parquet. Seasons before the last are
for training; the last season is held out for every number reported.

Writes OUT_DIR/completion.json (the table the simulator reads, plus metrics) and
OUT_DIR/calibration.svg.
"""
import json, sys
from pathlib import Path

import numpy as np
import pandas as pd
import lightgbm as lgb
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import brier_score_loss, log_loss, roc_auc_score

data_dir, sim_csv, out_dir = map(Path, sys.argv[1:4])
cal_csv = Path(sys.argv[4]) if len(sys.argv) > 4 else None
out_dir.mkdir(parents=True, exist_ok=True)
COLS = ["season", "pass_attempt", "sack", "qb_spike", "air_yards", "pass_location", "qb_hit",
        "down", "ydstogo", "yardline_100", "shotgun", "complete_pass", "interception"]
files = sorted(data_dir.glob("pbp_*.parquet"))
df = pd.concat([pd.read_parquet(f, columns=COLS) for f in files], ignore_index=True)
df = df[(df.pass_attempt == 1) & (df.sack == 0) & (df.qb_spike != 1)]
df = df.dropna(subset=["air_yards", "pass_location", "down"])
df = df[df.air_yards.between(-10, 60)]
df["loc"] = df.pass_location.map({"left": 0, "middle": 1, "right": 2})
df["outside"] = (df["loc"] != 1).astype(int)
df["air"] = df.air_yards.astype(float)
df["y"] = df.complete_pass.astype(int)

test_season = int(df.season.max())
tr, te = df[df.season < test_season], df[df.season == test_season]
print(f"train {len(tr)} throws ({sorted(tr.season.unique())}), test {len(te)} throws ({test_season})")

# features the simulator can supply at the moment of a throw
SIM_F = ["air", "outside", "qb_hit"]
# everything the play-by-play knows before the throw, for comparison
FULL_F = ["air", "outside", "qb_hit", "down", "ydstogo", "yardline_100", "shotgun"]

def fit_gbm(feats, mono):
    m = lgb.LGBMClassifier(n_estimators=400, learning_rate=0.03, num_leaves=15, min_child_samples=200,
                           subsample=0.8, subsample_freq=1, colsample_bytree=1.0,
                           monotone_constraints=mono, verbose=-1, random_state=7)
    m.fit(tr[feats], tr.y)
    return m

def spline_x(d):
    a = d.air.values
    knots = [0, 5, 10, 15, 20, 30]
    cols = [a] + [np.maximum(a - k, 0) for k in knots] + [d.outside.values, d.qb_hit.values]
    return np.column_stack(cols)

preds = {}
base = tr.y.mean()
preds["League average (no features)"] = np.full(len(te), base)

# the hand-tuned simulator, read as a predictor: its completion rate by air-yard bucket and pressure
bins = [-100, 0, 5, 10, 15, 20, 30, 100]
tb = pd.cut(te.air, bins, labels=False)
def sim_table(path):
    sim = pd.read_csv(path)
    sim["b"] = pd.cut(sim.air, bins, labels=False)
    return sim, sim.groupby(["b", "pressured"]).complete.mean()
sim, simtab = sim_table(sim_csv)
preds["Hand-tuned simulator rules"] = np.array([simtab.get((b, h), sim.complete.mean()) for b, h in zip(tb, te.qb_hit)])
if cal_csv:
    csim, ctab = sim_table(cal_csv)
    preds["Data-calibrated simulator"] = np.array([ctab.get((b, h), csim.complete.mean()) for b, h in zip(tb, te.qb_hit)])

lr = LogisticRegression(max_iter=2000).fit(spline_x(tr), tr.y)
preds["Logistic regression (depth spline, side, hit)"] = lr.predict_proba(spline_x(te))[:, 1]
g_sim = fit_gbm(SIM_F, [-1, 0, -1])
preds["LightGBM, simulator features (shipped)"] = g_sim.predict_proba(te[SIM_F])[:, 1]
g_full = fit_gbm(FULL_F, [-1, 0, -1, 0, 0, 0, 0])
preds["LightGBM, all pre-throw features"] = g_full.predict_proba(te[FULL_F])[:, 1]

def ece(y, p, n=10):
    q = pd.qcut(p, n, labels=False, duplicates="drop") if np.std(p) > 0 else np.zeros(len(p), dtype=int)
    d = pd.DataFrame({"y": y, "p": p, "q": q}).groupby("q").agg(y=("y", "mean"), p=("p", "mean"), n=("y", "size"))
    return float((abs(d.y - d.p) * d.n).sum() / d.n.sum()), d

metrics = []
for name, p in preds.items():
    e, _ = ece(te.y.values, p)
    metrics.append({"model": name, "brier": round(brier_score_loss(te.y, p), 4), "logloss": round(log_loss(te.y, np.clip(p, 1e-4, 1 - 1e-4)), 4),
                    "auc": round(roc_auc_score(te.y, p), 3) if np.std(p) > 0 else 0.5, "ece": round(e, 4)})
for m in metrics: print(f"{m['model']:48s} Brier {m['brier']:.4f}  log loss {m['logloss']:.4f}  AUC {m['auc']:.3f}  ECE {m['ece']:.4f}")

# completion by depth: real vs hand-tuned sim (what the simulator gets wrong)
real_b = te.groupby([tb, te.qb_hit]).y.agg(["mean", "size"])
depth = []
labels = ["behind LOS", "0-4", "5-9", "10-14", "15-19", "20-29", "30+"]
for b, lab in enumerate(labels):
    for h in (0, 1):
        r = real_b.loc[(b, h)] if (b, h) in real_b.index else None
        depth.append({"depth": lab, "hit": h, "real": round(float(r["mean"]), 3) if r is not None else None,
                      "n": int(r["size"]) if r is not None else 0,
                      "sim": round(float(simtab.get((b, h))), 3) if (b, h) in simtab.index else None})

# the table the simulator reads: P(complete | air yards, outside, pressured), air -5..50
grid = []
for air in range(-5, 51):
    row = []
    for outside in (0, 1):
        for hit in (0, 1):
            row.append(round(float(g_sim.predict_proba(pd.DataFrame([[air, outside, hit]], columns=SIM_F))[0, 1]), 4))
    grid.append(row)

out = {
    "about": "P(complete | air yards, outside the numbers, QB hit), LightGBM with monotone constraints, trained on nflverse play-by-play.",
    "source": "nflverse-data play-by-play (CC-BY-4.0), github.com/nflverse/nflverse-data",
    "train_seasons": sorted(int(s) for s in tr.season.unique()), "test_season": test_season,
    "train_n": int(len(tr)), "test_n": int(len(te)),
    "air_min": -5, "air_max": 50, "cols": ["inside", "inside_hit", "outside", "outside_hit"], "grid": grid,
    "metrics": metrics, "depth": depth,
}
# keep the simulator offsets that tools/train/fit-sim.mjs fitted to this (deterministic) model
old = out_dir / "completion.json"
if old.exists():
    prev = json.loads(old.read_text())
    if prev.get("grid") == grid:
        out.update({k: v for k, v in prev.items() if k.startswith("sim_")})
old.write_text(json.dumps(out, indent=1))

# calibration plot on the held-out season
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
plt.rcParams.update({"font.size": 10, "axes.spines.top": False, "axes.spines.right": False})
fig, ax = plt.subplots(figsize=(6, 5))
ax.plot([0, 1], [0, 1], color="#999", lw=1, ls="--", label="Perfect calibration")
styles = {"Hand-tuned simulator rules": "#d1495b", "Data-calibrated simulator": "#f0a202", "Logistic regression (depth spline, side, hit)": "#8a8a8a",
          "LightGBM, simulator features (shipped)": "#2e86de", "LightGBM, all pre-throw features": "#1b998b"}
for name, color in styles.items():
    if name not in preds: continue
    _, d = ece(te.y.values, preds[name])
    ax.plot(d.p, d.y, marker="o", ms=4, color=color, lw=1.8, label=name)
ax.set_xlabel("Predicted completion probability"); ax.set_ylabel(f"Actual completion rate ({test_season}, held out)")
ax.set_xlim(0, 1); ax.set_ylim(0, 1); ax.legend(frameon=False, fontsize=8, loc="upper left")
ax.set_title("Completion model calibration, deciles of predicted probability", fontsize=10)
fig.tight_layout(); fig.savefig(out_dir / "calibration.svg")
print("wrote", out_dir / "completion.json", "and calibration.svg")
