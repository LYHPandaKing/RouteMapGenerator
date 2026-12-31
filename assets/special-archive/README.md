# Special-route archive (observe-only)

Captured automatically every 3 hours by
`.github/workflows/special-archive.yml` (`tools/fetch_special_archive.py`):
route-list diff (KMB/CTB/NLB) plus government press-release monitoring.
New/changed/press-mentioned routes are captured with stop sequences into
`pending/` and an issue is opened for confirmation. Nothing here enters
the site's confirmed index (`assets/special-routes.json`) automatically.
Disappeared routes are marked `disappearedAt` in `state.json` and never
deleted. Trial period: observe precision for 4-6 weeks before confirming
candidates into the site.
