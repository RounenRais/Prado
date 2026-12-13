# Paper (elsarticle) — English and Turkish

- `prado_en.tex`, `prado_tr.tex` — the two versions; `refs.bib` — shared bibliography; `figures/` — figures.
- Compiled PDFs: `prado_en.pdf`, `prado_tr.pdf`.
- Build (no TeX Live needed): download [tectonic](https://github.com/tectonic-typesetting/tectonic/releases), then
  `tectonic prado_en.tex` and `tectonic prado_tr.tex` in this folder (it fetches `elsarticle` itself on first run).
  With TeX Live: `xelatex`, `bibtex`, `xelatex`, `xelatex` (the Turkish version needs XeLaTeX or LuaLaTeX).
- Figures: `uv run --with matplotlib --with pillow --with numpy python paper/make_figures.py` and
  `uv run --with matplotlib --with numpy python paper/make_figures_tr.py` (read `results/e*.json` and the derived images).
- Numbers in the text come from `results/e1.json`–`e9.json` (`node experiments/run.mjs e1 ... e9`).
