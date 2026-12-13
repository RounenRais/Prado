"""Builds the paper's figures from results/*.json and the derived images.
   uv run --with matplotlib --with pillow --with numpy python paper/make_figures.py
Language-neutral on purpose (axis labels in English abbreviations); captions live in the .tex files."""
import json, pathlib
import numpy as np
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from PIL import Image

R = pathlib.Path(__file__).resolve().parent.parent
FIG = R / "paper" / "figures"
FIG.mkdir(parents=True, exist_ok=True)
res = lambda n: json.load(open(R / "results" / f"{n}.json", encoding="utf-8"))
plt.rcParams.update({"font.size": 9, "axes.spines.top": False, "axes.spines.right": False, "figure.dpi": 150})
SHORT = {"las-meninas": "Meninas", "goya-3-mayo": "3 May", "breda": "Breda", "saturn": "Saturn", "goya-dog": "Dog",
         "annunciation": "Annunc.", "las-hilanderas": "Hilanderas", "carlos-v-muhlberg": "Mühlberg"}

def thumb(path, h=260):
    im = Image.open(path).convert("RGB"); w = int(im.width * h / im.height); return im.resize((w, h), Image.LANCZOS)

def strip(images, out, gap=6, bg=(255, 255, 255)):
    W = sum(i.width for i in images) + gap * (len(images) - 1); H = max(i.height for i in images)
    canvas = Image.new("RGB", (W, H), bg); x = 0
    for i in images: canvas.paste(i, (x, 0)); x += i.width + gap
    canvas.save(out, quality=92)

# --- F1: the stages of one painting ---------------------------------------------------------
a = R / "assets/artworks/las-hilanderas"
strip([thumb(a / "painting.jpg", 230), thumb(a / "derived/strokes_16.jpg", 230), thumb(a / "derived/strokes_8.jpg", 230), thumb(a / "derived/strokes_4.jpg", 230),
       thumb(a / "derived/edges.png", 230).convert("RGB"), thumb(a / "derived/background.jpg", 230)], FIG / "stages.jpg")

# --- F2: computed masks vs polygons (two new works) -------------------------------------------
strip([thumb(R / "docs/img/mask-overlay-las-hilanderas.jpg", 250), thumb(R / "docs/img/mask-overlay-carlos-v-muhlberg.jpg", 250)], FIG / "masks.jpg")

# --- F3: saliency examples ----------------------------------------------------------------------
tiles = []
for i in ["las-meninas", "goya-3-mayo", "las-hilanderas", "carlos-v-muhlberg"]:
    tiles += [thumb(R / f"assets/artworks/{i}/painting.jpg", 200), thumb(R / f"assets/artworks/{i}/derived/saliency.png", 200).convert("RGB")]
strip(tiles, FIG / "saliency.jpg", gap=4)

# --- F4: E1 saliency enrichment per painting -------------------------------------------------------
e1 = res("e1"); ids = e1["ids"]
fig, ax = plt.subplots(figsize=(6.4, 2.6))
w = 0.2; x = np.arange(len(ids))
for k, (key, lab, c) in enumerate([("full", "full", "#1b6ca8"), ("lightnessOnly", "lightness only", "#8fb8de"), ("coarseScales", "coarse scales", "#c9c9c9"), ("centreBias", "centre bias", "#d9822b")]):
    ax.bar(x + (k - 1.5) * w, [min(e1["perArt"][i][key]["enrichment"], 3.2) for i in ids], w, label=lab, color=c)
ax.axhline(1, color="k", lw=0.7, ls="--"); ax.set_xticks(x); ax.set_xticklabels([SHORT[i] for i in ids], rotation=25, ha="right")
ax.set_ylabel("enrichment"); ax.set_ylim(0, 3.4); ax.text(len(ids) - 0.5, 3.2, "Dog: 4.83 (cut)", ha="right", fontsize=7)
ax.legend(ncol=4, fontsize=7, frameon=False, loc="upper center", bbox_to_anchor=(0.5, 1.16))
fig.tight_layout(); fig.savefig(FIG / "e1_saliency.pdf"); plt.close(fig)

# --- F5: E3 hole filling ----------------------------------------------------------------------------------
e3 = res("e3"); S = e3["summary"]; names = ["telea", "navierStokes", "pushPull", "pushPullMirror", "full"]
lab = ["Telea", "N-S", "push-pull", "pp+mirror", "ours"]
fig, axs = plt.subplots(1, 3, figsize=(6.6, 2.2))
for ax, key, t in zip(axs, ["psnr", "ssim", "textureRatio"], ["PSNR (dB)", "SSIM", "texture ratio (1 = ideal)"]):
    vals = [S[n][key] for n in names]
    ax.bar(range(5), vals, color=["#c9c9c9"] * 4 + ["#1b6ca8"])
    ax.set_xticks(range(5)); ax.set_xticklabels(lab, rotation=40, ha="right"); ax.set_title(t, fontsize=8)
    if key == "textureRatio": ax.axhline(1, color="k", lw=0.7, ls="--")
    if key == "psnr": ax.set_ylim(min(vals) - 1.5, max(vals) + 0.7)
    if key == "ssim": ax.set_ylim(min(vals) - 0.05, max(vals) + 0.02)
fig.tight_layout(); fig.savefig(FIG / "e3_holes.pdf"); plt.close(fig)

# --- F6: E4 vanishing point -----------------------------------------------------------------------------------
e4 = res("e4"); T = e4["table"]; keys = sorted(T, key=int)
fig, axs = plt.subplots(1, 2, figsize=(5.6, 2.1))
share = [T[k]["outlierShare"] * 100 for k in keys]
for m, c, l in [("lsq", "#d9822b", "least squares (all segments)"), ("ransac", "#1b6ca8", "RANSAC + refinement")]:
    axs[0].plot(share, [T[k][m]["median"] for k in keys], "o-", color=c, label=l)
    axs[1].plot(share, [T[k][m]["success"] * 100 for k in keys], "o-", color=c, label=l)
axs[0].set_yscale("log"); axs[0].set_ylabel("median error (image width)"); axs[1].set_ylabel("success rate (%)")
for a_ in axs: a_.set_xlabel("outlier segments (%)")
axs[1].legend(fontsize=6.5, frameon=False, loc="center right")
fig.tight_layout(); fig.savefig(FIG / "e4_vp.pdf"); plt.close(fig)

# --- F7: E6 k-means fidelity ------------------------------------------------------------------------------------------
e6 = res("e6"); S6 = e6["summary"]; ks = e6["ks"]
fig, ax = plt.subplots(figsize=(3.2, 2.1))
ax.plot(ks, [S6[str(k)]["psnr"] for k in ks], "o-", color="#1b6ca8"); ax.set_xscale("log", base=2); ax.set_xticks(ks); ax.set_xticklabels(ks)
ax.set_xlabel("k"); ax.set_ylabel("PSNR (dB)", color="#1b6ca8")
ax2 = ax.twinx(); ax2.spines["right"].set_visible(True); ax2.plot(ks, [S6[str(k)]["deltaE"] for k in ks], "s--", color="#d9822b"); ax2.set_ylabel("mean ΔE76", color="#d9822b")
fig.tight_layout(); fig.savefig(FIG / "e6_kmeans.pdf"); plt.close(fig)
print("figures:", sorted(p.name for p in FIG.iterdir()))

# --- F8: depth prior: painting above, depth map below (bright = far) ------------------------------------------------
from matplotlib import cm
def depth_thumb(path, h=210):
    d = np.asarray(Image.open(path).convert("L"), dtype=np.float32) / 255.0
    rgb = (cm.magma(d)[..., :3] * 255).astype(np.uint8); im = Image.fromarray(rgb); w = int(im.width * h / im.height); return im.resize((w, h), Image.LANCZOS)
ids8 = ["las-meninas", "goya-3-mayo", "las-hilanderas", "carlos-v-muhlberg"]
top = [thumb(R / f"assets/artworks/{i}/painting.jpg", 210) for i in ids8]; bot = [depth_thumb(R / f"assets/artworks/{i}/derived/depth.png") for i in ids8]
cols = [Image.new("RGB", (max(t.width, b.width), 210 * 2 + 4), (255, 255, 255)) for t, b in zip(top, bot)]
for c, t, b in zip(cols, top, bot): c.paste(t, (0, 0)); c.paste(b, (0, 214))
strip(cols, FIG / "depth.jpg", gap=6)

# --- F9: E8 stroke painting -------------------------------------------------------------------------------------------------
e8 = res("e8"); L = e8["layerMean"]; A = e8["ablation"]
fig, axs = plt.subplots(1, 2, figsize=(6.6, 2.3))
axs[0].plot([l["strokes"] for l in L], [l["psnr"] for l in L], "o-", color="#1b6ca8"); axs[0].set_xscale("log")
for i, l in enumerate(L): axs[0].annotate(f"layer {i}", (l["strokes"], l["psnr"]), textcoords="offset points", xytext=(5, -11) if i < 3 else (-34, -12), fontsize=7)
axs[0].set_xticks([1000, 10000, 100000]); axs[0].set_xticklabels(["1k", "10k", "100k"]); axs[0].set_xlim(800, 130000)
axs[0].xaxis.set_minor_formatter(matplotlib.ticker.NullFormatter()); axs[0].xaxis.set_minor_locator(matplotlib.ticker.NullLocator())
axs[0].set_xlabel("strokes (mean of 8 paintings)"); axs[0].set_ylabel("PSNR (dB)")
names = ["full", "noBristles", "fewerLayers", "shortStrokes"]; lab = ["full", "no bristles", "2 layers", "short strokes"]
axs[1].bar(range(4), [A[n]["psnr"] for n in names], color=["#1b6ca8", "#c9c9c9", "#c9c9c9", "#c9c9c9"]); axs[1].set_xticks(range(4)); axs[1].set_xticklabels(lab, rotation=30, ha="right")
axs[1].set_ylim(20, 31); axs[1].set_ylabel("PSNR (dB)")
fig.tight_layout(); fig.savefig(FIG / "e8_strokes.pdf"); plt.close(fig)

# --- F10: screenshots from the running app ----------------------------------------------------------------------------------
P = R / "tools/.scratch/preview"
def shot(src, out, w=1500):
    im = Image.open(src).convert("RGB"); im = im.resize((w, int(im.height * w / im.width)), Image.LANCZOS); im.save(FIG / out, quality=86)
shot(P / "MONTAGE-appstages2.jpg", "app_strokes.jpg", 1400); shot(P / "MONTAGE-ab.jpg", "app_relief.jpg", 1400); shot(P / "hsv-las-hilanderas.png", "app_hall.jpg", 1400)
print("figures:", sorted(p.name for p in FIG.iterdir()))
