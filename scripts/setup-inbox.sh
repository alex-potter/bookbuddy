#!/usr/bin/env bash
# Puts the library inbox online, or updates it. Needs a free Cloudflare account (no card): log in first with
#   npx wrangler login
# and with GitHub's `gh`. Afterwards commit lib/library-inbox.ts, and share a book to try it.
set -euo pipefail
cd "$(dirname "$0")/../server/library-inbox"
REPO=alex-potter/cast-atlas

out=$(npx --yes wrangler@4 deploy 2>&1) || { echo "$out"; exit 1; }
echo "$out"
url=$(grep -oE 'https://cast-atlas-inbox\.[a-z0-9-]+\.workers\.dev' <<<"$out" | head -1)
[ -n "$url" ] || { echo "No address in the output above, so nothing else was done."; exit 1; }

# A new key each time: only the Worker and the workflow need it, and both get it here.
key=$(openssl rand -hex 32)
printf %s "$key" | npx --yes wrangler@4 secret put INBOX_KEY
printf %s "$key" | gh secret set LIBRARY_INBOX_KEY --repo "$REPO"
gh variable set LIBRARY_INBOX --repo "$REPO" --body "$url"
sed -i "s#^export const INBOX = .*#export const INBOX = process.env.NEXT_PUBLIC_LIBRARY_INBOX ?? '$url';#" ../../lib/library-inbox.ts
echo "Done: $url. Commit lib/library-inbox.ts."
