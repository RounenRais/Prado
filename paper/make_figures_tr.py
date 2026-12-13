"""Turkish-labelled versions of the three charts used in the Turkish paper (same data as make_figures.py).
   uv run --with matplotlib --with numpy python paper/make_figures_tr.py"""
import json, pathlib
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import matplotlib.ticker

R = pathlib.Path(__file__).resolve().parent.parent
FIG = R / "paper" / "figures"
res = lambda n: json.load(open(R / "results" / f"{n}.json", encoding="utf-8"))
plt.rcParams.update({"font.size": 9, "axes.spines.top": False, "axes.spines.right": False, "figure.dpi": 150})

# E3: hole filling
S = res("e3")["summary"]; names = ["telea", "navierStokes", "pushPull", "pushPullMirror", "full"]
lab = ["Telea", "N-S", "push-pull", "pp+yansıma", "bizimki"]
fig, axs = plt.subplots(1, 3, figsize=(6.6, 2.2))
for ax, key, t in zip(axs, ["psnr", "ssim", "textureRatio"], ["PSNR (dB)", "SSIM", "doku oranı (1 = ideal)"]):
    vals = [S[n][key] for n in names]
    ax.bar(range(5), vals, color=["#c9c9c9"] * 4 + ["#1b6ca8"])
    ax.set_xticks(range(5)); ax.set_xticklabels(lab, rotation=40, ha="right"); ax.set_title(t, fontsize=8)
    if key == "textureRatio": ax.axhline(1, color="k", lw=0.7, ls="--")
    if key == "psnr": ax.set_ylim(min(vals) - 1.5, max(vals) + 0.7)
    if key == "ssim": ax.set_ylim(min(vals) - 0.05, max(vals) + 0.02)
fig.tight_layout(); fig.savefig(FIG / "e3_holes_tr.pdf"); plt.close(fig)

# E4: vanishing point
T = res("e4")["table"]; keys = sorted(T, key=int)
fig, axs = plt.subplots(1, 2, figsize=(5.6, 2.1))
share = [T[k]["outlierShare"] * 100 for k in keys]
for m, c, l in [("lsq", "#d9822b", "en küçük kareler (tüm parçalar)"), ("ransac", "#1b6ca8", "RANSAC + iyileştirme")]:
    axs[0].plot(share, [T[k][m]["median"] for k in keys], "o-", color=c, label=l)
    axs[1].plot(share, [T[k][m]["success"] * 100 for k in keys], "o-", color=c, label=l)
axs[0].set_yscale("log"); axs[0].set_ylabel("ortanca hata (görüntü genişliği)"); axs[1].set_ylabel("başarı oranı (%)")
for a_ in axs: a_.set_xlabel("aykırı parçalar (%)")
axs[1].legend(fontsize=6.5, frameon=False, loc="center right")
fig.tight_layout(); fig.savefig(FIG / "e4_vp_tr.pdf"); plt.close(fig)

# E8: strokes
e8 = res("e8"); L = e8["layerMean"]; A = e8["ablation"]
fig, axs = plt.subplots(1, 2, figsize=(6.6, 2.3))
axs[0].plot([l["strokes"] for l in L], [l["psnr"] for l in L], "o-", color="#1b6ca8"); axs[0].set_xscale("log")
for i, l in enumerate(L): axs[0].annotate(f"katman {i}", (l["strokes"], l["psnr"]), textcoords="offset points", xytext=(5, -11) if i < 3 else (-40, -12), fontsize=7)
axs[0].set_xticks([1000, 10000, 100000]); axs[0].set_xticklabels(["1k", "10k", "100k"]); axs[0].set_xlim(800, 130000)
axs[0].xaxis.set_minor_formatter(matplotlib.ticker.NullFormatter()); axs[0].xaxis.set_minor_locator(matplotlib.ticker.NullLocator())
axs[0].set_xlabel("darbe sayısı (8 tablonun ortalaması)"); axs[0].set_ylabel("PSNR (dB)")
names = ["full", "noBristles", "fewerLayers", "shortStrokes"]; lab = ["tam", "kılsız", "2 katman", "kısa darbe"]
axs[1].bar(range(4), [A[n]["psnr"] for n in names], color=["#1b6ca8", "#c9c9c9", "#c9c9c9", "#c9c9c9"]); axs[1].set_xticks(range(4)); axs[1].set_xticklabels(lab, rotation=30, ha="right")
axs[1].set_ylim(20, 31); axs[1].set_ylabel("PSNR (dB)")
fig.tight_layout(); fig.savefig(FIG / "e8_strokes_tr.pdf"); plt.close(fig)
print("ok")
