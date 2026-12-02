#!/usr/bin/env bash
# Build here, copy to the server, install runtime deps there, restart.
#   DEPLOY_HOST=myserver deploy/deploy.sh
set -euo pipefail
cd "$(dirname "$0")/.."
HOST="${DEPLOY_HOST:?set DEPLOY_HOST to the ssh host of the server}"
DIR=battles-manager
NODE_BIN="${REMOTE_NODE_BIN:-/usr/bin}"   # folder with node on the server

node node_modules/vite/bin/vite.js build
ssh "$HOST" "mkdir -p ~/$DIR/secrets && chmod 700 ~/$DIR/secrets"
rsync -az --delete --exclude secrets --exclude node_modules \
	build package.json pnpm-lock.yaml deploy "$HOST:$DIR/"
ssh "$HOST" "cd ~/$DIR && PATH=$NODE_BIN:\$PATH npx -y pnpm@9 install --prod --frozen-lockfile --ignore-scripts \
	&& install -Dm644 deploy/battles-manager.service ~/.config/systemd/user/battles-manager.service \
	&& systemctl --user daemon-reload && systemctl --user enable battles-manager && systemctl --user restart battles-manager \
	&& sleep 2 && systemctl --user --no-pager status battles-manager | head -5"
