# LiteratureX 浏览器扩展

Chrome / Edge 与 Firefox 扩展：在论文页面保存元数据，并尝试用浏览器当前登录态抓取 PDF 到本地 LiteratureX 文库。

## 四步安装（推荐从设置页开始）

0. **准备文件**：保持 LiteratureX 运行，打开「设置 → 文献插件 → 浏览器扩展」，点击 **安装 / 更新浏览器扩展**。应用会把扩展复制到用户数据目录，并显示可复制的路径与「打开 Chrome / Edge / Firefox 扩展页」按钮。浏览器不允许应用直接安装扩展，最后一步需在浏览器中确认。
1. **复制 Token**：在同一个设置卡片或安装向导中点击「复制 Token」。
2. **加载扩展**：
   - Chrome / Edge：打开 `chrome://extensions`（Edge 为 `edge://extensions`），开启「开发者模式」，点击「加载已解压的扩展程序」，选择 `chrome` 文件夹。
   - Firefox 140+（推荐）：在设置页点击 **一键安装到 Firefox** 并在弹窗中确认；也可以把向导中显示的 `LiteratureX-firefox.xpi` 拖入 Firefox 窗口或双击安装。签名版本重启后仍然有效。
   - Firefox 临时调试：打开 `about:debugging#/runtime/this-firefox`，点击「临时载入附加组件」，选择 `firefox/manifest.json`。临时载入在重启后失效；开发构建没有签名包时使用这种方式。
3. **填写 Token**：在扩展选项页粘贴 Token，确认地址为 `http://127.0.0.1:47831`（以设置页显示的实际端口为准），点击「测试连接」。
4. **保存论文**：打开论文页面，点击扩展图标 →「保存到 LiteratureX」；或在 PDF 链接上右键 →「保存到 LiteratureX」。

## 能保存什么

- `citation_*`、Dublin Core、Open Graph、JSON-LD `ScholarlyArticle` 中的标题、作者、期刊、年份、卷期、页码、摘要、关键词、DOI。
- 页面中的 `citation_pdf_url`、`link[type="application/pdf"]`、`.pdf` 链接。
- 无 DOI 时，桌面端会用标题查 Crossref 补全。
- 已有同一 DOI/标题的文献会合并，不会重复创建。

## 常见问题

**连接失败**
- LiteratureX 是否正在运行？
- 设置页显示的 HTTP 端口是否与扩展选项一致？默认 `47831`。
- Token 是否复制完整？

**只保存了元数据，没有 PDF**
- 页面没有 PDF 链接，或 PDF 需要订阅/机构登录。扩展会优先用页面同源请求；跨域 PDF 会请求一次可选的站点访问权限，拒绝后只能保存元数据。
- 验证码、Cloudflare 或出版社限制也可能导致失败。
- 可在 LiteratureX 内用「下载开放获取 PDF」或手动导入。

**Firefox 重启后扩展消失**
- `about:debugging` 的临时载入只对当前会话有效。
- 长期使用请安装签名包：设置页 **一键安装到 Firefox**，或拖入/双击 `LiteratureX-firefox.xpi`。

## 隐私

扩展只向 `127.0.0.1` 上的 LiteratureX 发送数据，Token 保存在浏览器本地存储；不包含遥测，不访问第三方服务器。元数据补全由桌面端按既有 Crossref/OpenAlex 配置完成。
