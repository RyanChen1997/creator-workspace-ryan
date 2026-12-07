<img src="resources/brand/creator-workspace.png" width="80" height="80" alt="蓝色作品册图标">

# Ryan自媒体工作台

把一期内容的脚本、封面、成片和发布后的平台表现，放在同一个本地创作工作台里。

![账号总览：查看各平台的粉丝数与近期走势](assets/screenshots/account-overview.jpg)

![作品详情：同一期作品在多个平台的发布记录与表现](assets/screenshots/work-detail.jpg)

![平台数据：按投稿对比播放、互动和留存指标](assets/screenshots/platform-library.jpg)

## 如何安装

**[下载 Windows x64 安装包](https://github.com/RyanChen1997/creator-workspace-ryan/releases/latest/download/Ryan-Creator-Workspace-win-x64.exe)**　·　**[下载 macOS M 系列安装包](https://github.com/RyanChen1997/creator-workspace-ryan/releases/latest/download/Ryan-Creator-Workspace-mac-arm64.dmg)**　·　[所有版本与 SHA-256 校验值](https://github.com/RyanChen1997/creator-workspace-ryan/releases)

无需下载源码或安装 Node.js。

**Windows x64**：下载 `.exe` 安装包并运行。首版无发布者签名。如果出现 SmartScreen「Windows 已保护你的电脑」，先核对下载来源；若系统提供「更多信息 → 仍要运行」，可从这里继续。公司设备策略或 Smart App Control 可能不允许放行，不建议关闭整机安全防护。

**macOS（M 系列芯片）**：打开 `.dmg`，把「Ryan自媒体工作台」拖入「应用程序」，再从那里启动。首版没有 Apple Developer ID 签名或公证。如果仅因开发者未验证被阻止，先尝试打开一次，再到「系统设置 → 隐私与安全性」，确认应用名称和来源后点「仍要打开」。遇到恶意软件或文件损坏告警不要强行打开。

打开工作台后，点「初始化工作区」，选择一个空文件夹；已有工作区则点「打开工作区」。**只管理本地作品，到这里就完成了。**

官方安装包首次启动会自动向美国区 PostHog 发送使用统计（随机安装 ID、系统与版本、打开和连接结果、每日首轮批量同步情况），不发送账号或作品。可在「设置 → 关于工作台 → 使用统计」关闭，源码运行不发送。

**安装 Chrome 扩展（可选）**

1. 在工作台「设置」点「连接 Chrome 扩展」。工作台会自动复制扩展路径并打开配对页；未检测到扩展时，该页会显示安装教程和本机完整目录。扩展随软件提供，不需要另下 ZIP。
2. 在平时登录创作者后台的 Chrome 配置中打开 `chrome://extensions`，开启「开发者模式」，点「加载已解压的扩展程序」。
3. 选择刚复制的目录。Mac 可按 `⌘⇧G` 粘贴路径；Windows 可在文件选择器地址栏粘贴。按提示配对，工作台显示「已连接」后即可同步。
4. 以后升级工作台，如提示扩展有新版，只需在 Chrome 的扩展卡片点一次「重新加载」。

项目代码采用 [MIT 许可证](LICENSE)。第三方组件和平台标识的权利归各自权利人。
