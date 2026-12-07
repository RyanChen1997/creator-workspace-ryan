'use strict';
// Only the client/project token is public. Never package a personal/server API key.
const token = process.env.CW_POSTHOG_PROJECT_TOKEN || '';
if (token && !/^phc_[A-Za-z0-9_-]+$/.test(token)) throw Error('需要 phc_ 开头的 PostHog 公开项目 token');
module.exports = {
  appId: 'io.github.ryanchen1997.creatorworkspace', productName: 'Creator Workspace Ryan',
  artifactName: 'Creator-Workspace-Ryan-${version}-${os}-${arch}.${ext}',
  extraMetadata: { posthogProjectToken: token },
  npmRebuild: false, publish: null,
  files: ['src/**/*', 'package.json', 'resources/workspace-guide.md', 'prototypes/ledger/logos/**/*', 'prototypes/ledger/ledger.css', 'prototypes/v2-ui/base.css'],
  extraResources: [{ from: 'extensions/chrome', to: 'chrome-extension', filter: ['**/*', '!**/.DS_Store'] }],
  mac: { target: ['dmg'], icon: 'resources/brand/app.icns', identity: '-', notarize: false, hardenedRuntime: false, category: 'public.app-category.productivity' },
  win: { target: ['nsis'], icon: 'resources/brand/app.ico' },
  nsis: { oneClick: false, perMachine: false, allowToChangeInstallationDirectory: true },
};
