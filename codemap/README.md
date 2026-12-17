# Bhraman · Code Map

A one-page site: short project intro + a clickable code tree. Every file opens on GitHub.

## Set your repo
Repo and branch are preset in `index.html` (`jumon000/SIH2K25`, branch `bhraman`).
Or keep it and open the page with `?repo=your-user/bhraman&branch=main`.

## Deploy on Render
1. Push this folder to a GitHub repo (or a `codemap/` folder in the main repo).
2. Render → New → Static Site → pick the repo.
   - Build command: `echo ok` · Publish directory: `.` (or `codemap` if it's a subfolder)
   - Or New → Blueprint and it reads `render.yaml`.
3. Done. You get a `*.onrender.com` link.

## Update the tree
The inline `FILES` array in `index.html` lists files with one-line descriptions and line counts. Edit it if files change.
