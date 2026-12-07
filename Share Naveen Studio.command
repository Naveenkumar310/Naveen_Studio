#!/bin/zsh
# Double-click in Finder to switch on (or show) Naveen Studio's phone address. It never changes:
# https://naveen-studio.<your tailnet>.ts.net through Tailscale Funnel. Tailscale runs in the background by itself,
# so you can close this window. Naveen Studio must be running (Start Naveen Studio.command).
cd "${0:A:h}" || exit 1
export PATH="$HOME/.local/node/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v tailscale >/dev/null 2>&1; then
    print 'Installing Tailscale…'
    brew install tailscale || { read '?Could not install Tailscale. Press Enter to close…'; exit 1; }
fi
node bin/studio-share.mjs "$@"
read '?Press Enter to close this window (phone access stays on)…'
