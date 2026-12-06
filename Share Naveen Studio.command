#!/bin/zsh
# Double-click in Finder to open Naveen Studio on your phone through a temporary Cloudflare link.
# Naveen Studio must be running (Start Naveen Studio.command). Close this window to switch phone access off.
cd "${0:A:h}" || exit 1
export PATH="$HOME/.local/node/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v cloudflared >/dev/null 2>&1; then
    print 'Installing cloudflared (Cloudflare’s tunnel program)…'
    brew install cloudflared || { read '?Could not install cloudflared. Press Enter to close…'; exit 1; }
fi
node bin/studio-share.mjs
read '?Press Enter to close…'
