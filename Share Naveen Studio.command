#!/bin/zsh
# Double-click in Finder to switch on (or show) Naveen Studio's phone address. It never changes: your own domain
# through a Cloudflare Tunnel that runs in the background by itself, so you can close this window.
# Naveen Studio must be running (Start Naveen Studio.command). First time only: node bin/studio-share.mjs --setup app.<your domain>
cd "${0:A:h}" || exit 1
export PATH="$HOME/.local/node/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v cloudflared >/dev/null 2>&1; then
    print 'Installing cloudflared (Cloudflare’s tunnel program)…'
    brew install cloudflared || { read '?Could not install cloudflared. Press Enter to close…'; exit 1; }
fi
node bin/studio-share.mjs "$@"
read '?Press Enter to close this window (phone access stays on)…'
