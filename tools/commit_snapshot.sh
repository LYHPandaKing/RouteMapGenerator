#!/usr/bin/env bash
# Commit generated snapshot files and push, rebasing onto any commits that
# landed on main while the (long) fetch was running. Diagnostics are printed
# at every step so a failed run log shows exactly where and why it failed.
# Usage: commit_snapshot.sh "<commit message>" <path> [<path> ...]
set -uo pipefail

MESSAGE="$1"
shift

git config user.name "github-actions[bot]"
git config user.email "github-actions[bot]@users.noreply.github.com"

echo "== snapshot commit diagnostics =="
echo "local HEAD:  $(git rev-parse HEAD)"
echo "remote main: $(git ls-remote origin refs/heads/main | cut -f1)"
echo "paths: $*"

# Only add paths that exist: a not-yet-seeded snapshot part must not
# make git add fail and silently stage nothing.
existing=()
for path in "$@"; do
  [ -e "$path" ] && existing+=("$path")
done
echo "existing paths: ${existing[*]:-none}"
[ "${#existing[@]}" -gt 0 ] && git add -- "${existing[@]}"
if git diff --cached --quiet; then
  echo "no change in snapshot paths; nothing to commit"
  exit 0
fi

echo "-- staged changes --"
git diff --cached --name-status
git diff --cached --stat

git commit -m "$MESSAGE" || { echo "ERROR: git commit failed"; exit 1; }
echo "committed: $(git rev-parse HEAD)"

for attempt in 1 2 3 4 5; do
  echo "-- push attempt $attempt --"
  echo "local HEAD:  $(git rev-parse HEAD)"
  echo "remote main: $(git ls-remote origin refs/heads/main | cut -f1)"
  if git push origin HEAD:main; then
    echo "push succeeded on attempt $attempt"
    exit 0
  fi
  echo "push attempt $attempt failed; fetching origin/main to diagnose"
  if ! git fetch origin main; then
    echo "ERROR: git fetch failed on attempt $attempt"
    sleep $((attempt * 5))
    continue
  fi
  echo "origin/main now: $(git rev-parse origin/main)"
  echo "recent origin/main commits:"
  git log --oneline -3 origin/main
  echo "ahead/behind (local vs origin/main): $(git rev-list --left-right --count HEAD...origin/main)"
  if git merge-base --is-ancestor origin/main HEAD; then
    echo "origin/main is already an ancestor; push failure is not a main-moved collision"
    sleep $((attempt * 5))
    continue
  fi
  echo "main moved during fetch; rebasing snapshot commit onto origin/main"
  if ! git rebase origin/main; then
    echo "ERROR: rebase conflict; conflicted files:"
    git diff --name-only --diff-filter=U
    git status --short
    git rebase --abort
    echo "snapshot NOT pushed; previous snapshot remains live"
    exit 1
  fi
  echo "rebase ok; new local HEAD: $(git rev-parse HEAD)"
  sleep $((attempt * 5))
done

echo "ERROR: push failed after 5 attempts; snapshot NOT pushed, previous snapshot remains live"
exit 1
