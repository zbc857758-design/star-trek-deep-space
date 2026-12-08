# Windows 更新检查

在 Windows x64 正式游戏包的主菜单打开「游戏更新」。默认不开机联网；可手动按「检查更新」，也能勾选「启动时自动检查」。下次打开主菜单时，游戏向这个 fork 的公开 [GitHub Releases API](https://docs.github.com/en/rest/releases/releases#get-the-latest-release) 查询版本，不发送游戏帐号、存档、授权或 Cookie。关掉选项后，下次启动不会自动检查，手动按钮仍可用。

只有版本较新、是正式发布且有相应 Windows 文件时才提示。安装版对应 setup.exe；便携版对应 portable.zip。提示之后按「打开发布页」并确认，游戏只把该 fork 的发布页交给浏览器；绝不静默下载、解压、覆盖或运行安装包。找不到正式包、断网或被限流时不影响游玩。

便携版先彻底退出游戏，备份完整的 `PortableData`，把新版解压到独立目录。保留旧目录作为回退，如需迁移存档，从备份复制到新版本，再检查能否打开原存档。不要用 ZIP 里的默认数据覆盖唯一一份旧档。安装版运行安装器前应核对发布者及签名。

## 发布约定

- 上游仓库、草稿、预发布、普通分支 ZIP 和 CI 临时产物都不是游戏更新源。仅使用 `zbc857758-design/star-trek-deep-space` 的正式 Release；给验证过的游戏构建标记 **latest**。Windows x64 游戏以外的发布不应替代这个 latest。
- 构建版本 `X.Y.Z` 与正式标签 `vX.Y.Z` 对齐；Windows 安装包为 `Enterprise-D-Flight-X.Y.Z-win-x64-setup.exe`，便携包为 `Enterprise-D-Flight-X.Y.Z-win-x64-portable.zip`。若发布的客户端包缺少其中一项，对应安装类型会显示「还没有匹配的 Windows 包」。
- 目前无发布签名密钥和可信的旁路安装机制。GitHub 元数据只用于发现正式包，不是下载文件的签名或内容验证；此实现不构建自动安装路径。任何未来自动安装都必须先建立可信发布签名及便携版备份、迁移和回滚流程。
- `npm run test:updates` 用本地构造的发布数据验证自动检查、更新来源与确认流程。
