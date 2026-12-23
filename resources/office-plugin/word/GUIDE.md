# Microsoft Word 加载项安装说明

本说明仅适用于 **Microsoft Word** 的 LiteratureX Office.js 加载项。WPS Writer 请打开 WPS 卡片内的「WPS 安装说明」，浏览器扩展请打开浏览器卡片内的「浏览器扩展安装说明」。

> 使用加载项时需保持 **LiteratureX 桌面应用正在运行**。加载项只访问本机 `127.0.0.1`，不会上传文献数据。

## 安装

Word 加载项通过本机 HTTPS 服务加载，需要先信任一个仅用于 `127.0.0.1` 的本地证书。

1. 打开 LiteratureX → **设置 → 文献插件**。
2. 在 **Microsoft Word 加载项** 卡片点击 **安装 / 更新 Word 加载项**，阅读确认框后继续。
   - 程序会生成本地自签名证书，并尝试加入当前用户的“受信任的根证书颁发机构”。
   - 如果系统拒绝，按界面提示执行 `certutil -user -addstore -f Root <证书路径>`。
3. 在 Word 中打开 **插入 → 获取加载项 → 我的加载项 → 上传我的加载项**。
4. 选择设置页技术信息中显示的 `manifest.xml`（默认位于 `%APPDATA%\LiteratureX\office-addin\manifest.xml`）。
5. 安装后 Word 的 **开始** 选项卡会出现 **LiteratureX 参考文献** 按钮，点击打开任务窗格；搜索本地文库并插入引用。
   - 如果之前上传过旧版 `manifest.xml`，请重新上传一次以启用开始选项卡按钮与常驻功能。

## 使用

1. 在任务窗格搜索本地 LiteratureX 文库。
2. 勾选文献，点击 **插入引用**。
3. 点击 **参考文献表** 在文档末尾插入完整条目。
4. 在 **文档首选项** 中可选择 APA、GB/T 7714、Nature、IEEE 等公开格式，也可在“从 Zotero 样式库下载 CSL 格式”中联网搜索并下载 Zotero 的 CSL 样式（如 Nature Communications），下载后直接用于引用与参考文献。

## 接管已有引用

如果文档中已有 **Zotero、EndNote 或 Mendeley** 插入的引用字段，打开 LiteratureX 任务窗格后会自动提示“检测到 … 处引用”，点击 **接管引用** 即可：

- 把引用中的文献信息导入本地 LiteratureX 文库（已存在的按 DOI / 标题自动匹配，不重复创建）。
- 把外部引用字段转换为 LiteratureX 引用，保留文档中原有的引用格式与参考文献格式，旧参考文献表也会一并接管为 LiteratureX 参考文献表。
- 插件修改引用/参考文献时会临时关闭修订记录并在完成后恢复，即使文档开启了修订模式也不会留下修订痕迹。
- 之后可继续在 LiteratureX 中统一管理这些文献。

该操作会修改文档内容，建议先保存文档；若引用字段被锁定则无法接管。

## 常驻任务窗格

在 LiteratureX **设置 → 文献插件** 开启 **常驻任务窗格** 后，Word 会为使用过插件的文档记住自动展开任务窗格的设置：下次打开该文档时自动显示 LiteratureX 任务窗格。首次使用某篇文档时仍需手动从 **LiteratureX 参考文献** 按钮打开一次；关闭开关并再次打开任务窗格后，会取消该文档的自动展开。

已引用文献 ID 保存在 Word 文档设置中，重新打开文档后可继续更新引用与参考文献表。

## 常见问题

- **Word 提示无法打开加载项**：确认 LiteratureX 正在运行；确认证书已加入“当前用户 → 受信任的根证书颁发机构”；Office 首次使用 localhost 加载项时可能提示 Edge WebView2 loopback 例外，选择允许。
- **任务窗格空白**：Office.js 从 Microsoft CDN 加载，需要网络；文献数据仍只在本机传输。
- **端口被占用**：Word 使用本机 HTTPS `127.0.0.1:47832`；关闭占用端口的程序后重启 LiteratureX。
- **证书未信任**：在设置页重新执行 **安装 / 更新 Word 加载项**，或按提示手动导入证书。
- **找不到 manifest.xml**：展开 Word 卡片底部的「技术信息」查看实际路径。

## 卸载

删除 Word 中的加载项，并在设置页清除本地证书（如有需要）：

```bat
certutil -user -delstore Root <证书指纹>
```

证书只用于 `127.0.0.1` / `localhost`，不会影响其他网站。

## 隐私

Word 任务窗格由本机服务注入随机 Token，只访问 `127.0.0.1`。Word 会从 Microsoft CDN 加载 Office.js；文献数据不会离开本机。
