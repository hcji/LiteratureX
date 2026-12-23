# WPS Writer 加载项安装说明

本说明仅适用于 **WPS Writer** 的 LiteratureX 加载项。Microsoft Word 请打开 Word 卡片内的「Word 安装说明」，浏览器扩展请打开浏览器卡片内的「浏览器扩展安装说明」。

> 使用加载项时需保持 **LiteratureX 桌面应用正在运行**。加载项只访问本机 `127.0.0.1`，不会上传文献数据。

## 安装

1. 打开 LiteratureX → **设置 → 文献插件**。
2. 在 **WPS Writer 加载项** 卡片点击 **安装 / 更新 WPS 加载项**，确认后等待完成。
3. 完全退出并重新启动 WPS Writer。
4. 在 WPS Writer 顶部找到 **LiteratureX** 选项卡，点击 **插入参考文献**。

安装器会把加载项复制到 `%APPDATA%\kingsoft\wps\jsaddons\LiteratureX_<version>`，并把条目合并进同目录的 `publish.xml`，不会删除其他加载项。

## 使用

1. 在任务窗格搜索本地 LiteratureX 文库。
2. 勾选文献，点击 **插入引用**。
3. 点击 **参考文献表** 在文档末尾插入完整条目。
4. 在 **文档首选项** 中可选择 APA、GB/T 7714、Nature、IEEE 等公开格式，也可在“从 Zotero 样式库下载 CSL 格式”中联网搜索并下载 Zotero 的 CSL 样式（如 Nature Communications），下载后直接用于引用与参考文献。

## 接管已有引用

如果文档中已有 **Zotero、EndNote 或 Mendeley** 插入的引用字段，打开 LiteratureX 任务窗格后会自动提示“检测到 … 处引用”，点击 **接管引用** 即可：

- 把引用中的文献信息导入本地 LiteratureX 文库（已存在的按 DOI / 标题自动匹配，不重复创建）。
- 把外部引用字段转换为 LiteratureX 引用，保留文档中原有的引用格式与参考文献格式，旧参考文献表也会一并接管为 LiteratureX 参考文献表。
- 之后可以继续使用 LiteratureX 的格式设置、刷新引用与更新参考文献。
- 插件修改引用/参考文献时会临时关闭修订记录并在完成后恢复，即使文档开启了修订模式也不会留下修订痕迹。

也可以直接点击 WPS 顶部 **LiteratureX → 接管引用** 按钮。该操作会修改文档内容，建议先保存文档；若文档受保护或字段被锁定则无法接管。

## 常驻任务窗格

在 LiteratureX **设置 → 文献插件** 开启 **常驻任务窗格** 后，WPS 会作为常驻加载项在启动或打开文档时自动展开 LiteratureX 任务窗格，无需每次点击“插入/编辑引用”。关闭开关后恢复手动打开。设置会同步写入已安装加载项的 `js/config.js`；若 WPS 已处于打开状态，重新打开文档或重启 WPS 后生效。

已引用文献 ID 保存在 WPS 文档变量中，重新打开文档后可继续更新引用与参考文献表。

## 常见问题

- **WPS 中没有 LiteratureX 选项卡**：确认已完全退出并重启 WPS；确认 `%APPDATA%\kingsoft\wps\jsaddons\publish.xml` 中存在 `LiteratureX` 条目。
- **安装后没有生效**：在设置中重新点击 **安装 / 更新 WPS 加载项**，然后完全重启 WPS。
- **无法连接本地服务**：确认 LiteratureX 正在运行；检查设置页显示的 HTTP 端口是否被其他程序占用。
- **企业版 WPS 不显示第三方加载项**：企业策略或 `oem.ini` 可能禁用 JS 加载项，需要由管理员放行。

## 卸载

在设置页点击 **卸载 WPS 加载项**。只会移除 LiteratureX 的加载项目录和 `publish.xml` 条目，不会删除文献、PDF 或笔记。

## 隐私

WPS 加载项从本机 `js/config.js` 读取 API 地址与随机 Token，只访问 `127.0.0.1`。文献数据不会离开本机。
