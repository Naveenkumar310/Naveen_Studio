#!/bin/zsh
# Double-click in Finder to start Naveen Studio and open it in your browser.
cd "${0:A:h}" || exit 1
export PATH="$HOME/.local/node/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
URL="http://127.0.0.1:4310/"
if ! command -v npm >/dev/null 2>&1; then
    print 'Naveen Studio needs Node.js 22 or later. Install Node, then run this launcher again.'
    read '?Press Enter to close…'
    exit 1
fi
if curl -fsS "${URL}api/health" >/dev/null 2>&1; then
    print "Naveen Studio is already running at $URL"
    open "$URL"
    exit 0
fi
if [ ! -d node_modules ]; then
    print 'Installing for the first time…'
    npm install --cache "${TMPDIR:-/tmp}/my-studio-npm-cache" || exit 1
fi
print 'Building Naveen Studio…'
npm run build --silent || { read '?The build failed. Press Enter to close…'; exit 1; }
# Open the browser only once the service answers (up to 60 seconds).
( for i in {1..120}; do
    if curl -fsS "${URL}api/health" >/dev/null 2>&1; then open "$URL"; exit 0; fi
    sleep 0.5
  done ) &
print "Naveen Studio is starting at $URL"
print 'Keep this window open while you use it. Press Control-C to stop.'
npm start
