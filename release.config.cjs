'use strict';
const { buildMetadata } = require('./scripts/release-telemetry.cjs');
const { displayName } = require('./package.json');
module.exports = {
  appId: 'io.github.ryanchen1997.creatorworkspace', productName: displayName,
  artifactName: displayName + '-${version}-${os}-${arch}.${ext}',
  extraMetadata: buildMetadata(process.env.CW_PACKAGE_TARGET, process.env.CW_POSTHOG_PROJECT_TOKEN),
  npmRebuild: false, publish: null,
  files: ['src/**/*', 'package.json', 'resources/workspace-guide.md', 'prototypes/ledger/logos/**/*', 'prototypes/ledger/ledger.css', 'prototypes/v2-ui/base.css'],
  extraResources: [{ from: 'LICENSE', to: 'LICENSE-Ryan-workspace.txt' }, { from: 'extensions/chrome', to: 'chrome-extension', filter: ['**/*', '!**/.DS_Store'] }],
  mac: { target: ['dmg'], icon: 'resources/brand/app.icns', identity: '-', notarize: false, hardenedRuntime: false, category: 'public.app-category.productivity' },
  win: { target: ['nsis'], icon: 'resources/brand/app.ico' },
  nsis: { oneClick: false, perMachine: false, allowToChangeInstallationDirectory: true },
};
