#!/usr/bin/env bash
# Builds the public site in _site/: the same command for GitHub Pages and Cloudflare. The local data copy
# (web/data/) is never included: the site reads Supabase and needs login.
set -euo pipefail
cd "$(dirname "$0")/.."
# Public by design (every visitor's browser receives them; access is decided by the login and the database rules).
SUPABASE_URL="${SUPABASE_URL:-https://umqvrsehcukghlkjeccu.supabase.co}"
SUPABASE_ANON_KEY="${SUPABASE_ANON_KEY:-sb_publishable_fRyNoPmNpIBLZd3wH-wQ0Q_z2CY2gK0}"
VERSION="${WORKERS_CI_COMMIT_SHA:-${GITHUB_SHA:-$(git rev-parse HEAD)}}"
VERSION="${VERSION:0:7}"

rm -rf _site
mkdir _site
cp -r web/index.html web/css web/js web/img web/deploy/_headers _site/
printf 'window.TRI_CONFIG = {"supabaseUrl": "%s", "supabaseAnonKey": "%s"};\n' "$SUPABASE_URL" "$SUPABASE_ANON_KEY" > _site/config.js
# New version = new file names for the browser, so nobody keeps an old layout from its cache.
sed -i "s#css/app.css\"#css/app.css?v=$VERSION\"#; s#js/app.js\"#js/app.js?v=$VERSION\"#" _site/index.html
grep -q "app.css?v=$VERSION" _site/index.html
grep -q "app.js?v=$VERSION" _site/index.html
test ! -e _site/data
echo "Site ready: $(find _site -type f | wc -l) files, version $VERSION"
