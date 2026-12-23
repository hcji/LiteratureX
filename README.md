# LiteratureX

LiteratureX 是一个**本地优先的 AI 文献工作台**，把期刊 RSS 发现、Zotero 式文献库、PDF 管理、用户自定义层级分类体系与 AI 多标签分类整合在一个桌面应用中。

> Local-first academic literature intelligence: journal RSS discovery → article collection → AI classification → unified library → search → AI assistant.

GitHub: <https://github.com/hcji/LiteratureX>  
网站：<https://hcji.github.io/LiteratureX/>

Windows 10/11 x64 安装包与便携版：[最新 Release](https://github.com/hcji/LiteratureX/releases/latest)

![Library](docs/screenshots/library.png)

## 功能

### 文献发现（Discover）
- 按期刊名称 / ISSN 搜索期刊（Crossref + OpenAlex）。
- 自动发现 RSS/Atom 源：官网 `<link rel="alternate">` autodiscovery、出版社模板、ISSN 端点、常见路径，并逐条抓取验证。
- 手动输入 RSS 地址作为兜底；没有可靠源时明确提示。
- 订阅管理：自定义分组、出版社分组、同步频率、启停、手动刷新。
- 后台增量同步：ETag/Last-Modified 条件请求、按 DOI / 标题去重、只补全缺失字段、同步历史与错误记录。
- 订阅文章按当前显示范围后台分类：默认显示前 50 条，点 **查看更多** 后继续分类新显示的条目；分类完成前先按无标签显示，完成后自动刷新标签。
- 发现页默认“智能排序”：未读优先，已分类在前，未匹配分类的靠后。
- **分类标签筛选**：按已分配的标签多选筛选订阅条目；选中标签后自动切换“兴趣匹配”排序，按画像亲和度与分类置信度把越匹配的条目排在越前，并显示匹配百分比。
- 右键任意订阅条目可 **评价与库内文章的匹配度**：给出综合匹配分、画像匹配、库内相似度、共享主题/关键词与最相似的库内论文，可选 AI 深入解读。
- 三视图 Feed（列表 / 紧凑 / 详情）、已读/未读、星标、原文链接、开放获取 PDF 下载。
- 各页面左右分栏（导航、订阅列表、文库侧栏、分类树、AI 助手、详情面板）可拖动调宽，双击分隔条恢复默认，宽度自动记忆。

![Discover](docs/screenshots/discover.png)

### 文献库（My Library）
- 统一记录 RSS 元数据、手动引用、BibTeX/RIS/JSON 导入与 PDF。
- 单文件 / 多文件 / 文件夹 / 拖拽导入 PDF；SHA-256 去重。
- EmbedPDF / PDFium（WebAssembly）文本与元数据提取、DOI 识别、Crossref/OpenAlex/Semantic Scholar/PubMed 元数据补全。
- 托管存储（复制到应用目录）或链接存储（保留原位置）；删除文件需显式确认。
- 三栏布局、可点击表头排序（标题/作者/期刊/年份/添加日期）、排序、筛选、多选、批量操作、软删除回收站。
- 列表支持复选框、**Shift 连选**和 Ctrl/Cmd 点选；右键已选条目即可批量标已读/未读、星标、加入文库、移入回收站等。批量写入使用单事务（1000 篇也不会因逐条 IPC 卡死）。
- 双击文献行在内置 PDF 阅读器中打开（EmbedPDF / PDFium：连续滚动、缩放、默认适应宽度、全文搜索与结果高亮）；默认缩放可在设置中改为适应整页或自动；右键可改用系统应用打开；无 PDF 时回退到出版社页面或 DOI。
- 右侧元数据栏可收起/显示；分类支持多选合并，并由 LLM 生成合并后的名称、描述与关键词。
- 元数据编辑、笔记、阅读状态、收藏、PDF 预览。
- 长耗时操作（PDF 导入、分类、LLM 整理、RSS 同步、备份等）在侧边栏任务列表、顶部进度条和页面内联进度中显示百分比或完成状态。

![Library](docs/screenshots/library.png)

### 用户自定义 AI 分类（Collections）
- 任意层级分类树：名称、描述、关键词、同义词、分类指令、优先级、颜色、启停。
- 分类关键词与同义词按界面语言显示和编辑（中文或 English，二选一）；另一种语言的数据保留，切换界面语言即可编辑，不会同时出现。
- AI 多标签分类，返回结构化 JSON：分类、置信度、证据、匹配关键词、理由、摘要、未匹配主题、是否需人工复核。
- 高/中/低置信度策略与可配置阈值。
- 审核队列、证据展示、分类历史；人工接受/拒绝/手动增删。
- **人工修正不会被后续同步或重分类覆盖**。
- 单篇 / 批量 / 全库重分类，后台任务进度。
- **LLM 自动整理**：处理全部未分类文献；可设置最多新增类别数、用于生成新类别的抽样条数、是否发送全文（默认只发送题目与摘要）以及思考深度（默认中低）。新类别仅由抽样文献产生，低置信度分类会标记复核。
- AI 分类体系改进建议（仅建议，用户确认后才创建分类/关键词）。

![AI organize](docs/screenshots/organize.png)

### 研究兴趣画像与文章显示
- 从库内文献自动生成 **研究兴趣画像**：自然语言总结 + 主题雷达图 + 高频概念 + 分类亲和度，默认使用本地统计，完全离线。
- 可选 **AI 优化** 重写画像叙述与主题；画像缓存并随文库内容、分类体系与界面语言自动更新。
- 画像用于发现页“兴趣匹配”排序与右键匹配度评价。
- **文章显示语言默认原文且不自动翻译**；可在设置中改为跟随界面、中文或 English，需要翻译时调用已配置的 AI，译文写入本地缓存，详情页可随时切换原文/译文。未配置 AI 时显示原文，不伪造译文。

![Interest profile](docs/screenshots/interest.png)

### 搜索与 AI 助手
- SQLite FTS5 统一检索：标题、摘要、作者、期刊、DOI、关键词、全文、AI 摘要、分类名、笔记。
- 布尔/短语/前缀查询、筛选、bm25 相关性排序、命中片段高亮。
- AI 助手：选文摘要、结构抽取、多文比较、库内问答、相关文献、趋势分析。
- 引用映射到真实库内文献，区分论文证据与 AI 推断；全文发送默认关闭。
- 无 API Key 时提供抽取式摘要、库内检索和统计兜底，不编造内容。

![Assistant](docs/screenshots/assistant.png)

### 数据与设置
- OpenAI 兼容 API 配置（endpoint / model / key），Key 使用操作系统安全存储（Windows DPAPI）加密。
- RSS、存储、外观（中英文 / 明暗主题 / 文章显示语言 / PDF 默认缩放）设置。
- BibTeX / RIS / CSV / JSON 导入导出；数据库 + 托管 PDF 完整备份与恢复；每日自动数据库快照。
- 仪表盘：总量、本周新增、未读、待审核、订阅期刊、分类分布、来源、同步状态，以及研究兴趣画像。

![Settings](docs/screenshots/settings.png)

### WPS / Microsoft Word 文献插件
- 在 **设置 → 文献插件** 一键安装/更新 WPS Writer 加载项，并生成 Microsoft Word 的 Office.js 加载项。
- 任务窗格直接搜索本地 LiteratureX 文库，插入数字引用 `[1]` 或作者-年份引用，并在文末生成参考文献表。
- **接管已有引用**：自动识别文档中由 Zotero / EndNote / Mendeley 插入的引用字段，点击“接管引用”即可导入文献并转换为 LiteratureX 引用与参考文献表。
- **常驻任务窗格**：在设置中开启后，WPS / Word 打开文档时自动显示 LiteratureX 任务窗格；Word 开始选项卡提供“LiteratureX 参考文献”按钮。
- **Zotero CSL 样式下载**：文档首选项可直接联网搜索并下载 Zotero 样式库中的 CSL 样式（如 Nature Communications），支持引用与参考文献排版；也可在浏览器中打开 Zotero 样式库。
- WPS 使用本地 `127.0.0.1:47831` HTTP 服务；Word 使用本机 HTTPS `127.0.0.1:47832` 和一次性信任的本地证书。
- 引用编号/已引用文献保存在文档设置或文档变量中，关闭再打开仍可继续更新。
- 插件服务使用随机令牌、仅监听回环地址，文献数据不离开本机。

![Citation add-ins](docs/screenshots/plugins.png)

WPS、Word、浏览器扩展各自卡片内有对应的安装说明；架构与故障排查见 [docs/OFFICE_PLUGIN.md](docs/OFFICE_PLUGIN.md) 和 [docs/BROWSER_EXTENSION.md](docs/BROWSER_EXTENSION.md)。

### 浏览器扩展（Chrome / Edge / Firefox）
- 在论文页面一键保存标题、作者、期刊、DOI 等元数据；检测到 PDF 时使用浏览器当前登录态抓取，失败则仅保存元数据并保留链接。
- 支持 `citation_*`、Dublin Core、Open Graph、JSON-LD `ScholarlyArticle`，未识别 DOI 时由桌面端按标题查 Crossref 补全。
- PDF 链接右键也可直接交给 LiteratureX；同一 DOI/标题会合并，不重复建档。
- 扩展只访问 `127.0.0.1` 上的 LiteratureX，使用设置页生成的 Token 鉴权。

**四步安装（设置页协助）**

1. **设置 → 文献插件 → 浏览器扩展**，点击 **安装 / 更新浏览器扩展**。LiteratureX 会把扩展复制到应用数据目录，并弹出安装向导。
2. 按向导安装：
   - **Firefox**：点击 **一键安装到 Firefox** 并在弹窗中确认；也可把向导中显示的 `LiteratureX-firefox.xpi` 拖入 Firefox 窗口或双击安装。
   - **Chrome / Edge**：点击 **打开 Chrome / Edge 扩展页**，按提示加载 `chrome` 文件夹；浏览器不允许应用静默安装扩展。
3. 回到向导复制 Token，在扩展选项页粘贴并点击 **测试连接**；设置页会显示“已连接”。
4. 打开论文页面，点击扩展图标 → **保存到 LiteratureX**；或在 PDF 链接上右键保存。

详细说明与限制见 [docs/BROWSER_EXTENSION.md](docs/BROWSER_EXTENSION.md)。

## 下载与安装

- [最新 Release](https://github.com/hcji/LiteratureX/releases/latest)
  - `LiteratureX.Setup.0.1.3.exe`：Windows 安装包
  - `LiteratureX.0.1.3.exe`：免安装便携版
  - `LiteratureX-extension-chrome-0.1.3.zip` / `LiteratureX-extension-firefox-0.1.3.zip`：浏览器扩展
- 系统要求：Windows 10/11 x64
- 安装包未签名，首次运行可能被 Windows SmartScreen 提示
- 首次启动为空库，可直接导入 PDF 或添加期刊

## 使用指南

### 1. 添加期刊并同步文章

1. 打开 **发现 → 添加期刊**。
2. 输入期刊名或 ISSN，等待 Crossref/OpenAlex 返回候选；也可以直接填 RSS/Atom 地址。
3. 选择订阅源并确认，LiteratureX 会自动发现官网 RSS、拉取最近文章。
4. 之后可在左侧订阅列表右键：**同步、编辑、暂停/恢复、复制 Feed URL、取消订阅**。
5. 同步后的文章默认只进入发现页；点 **加入文库** 才会进入 My Library。发现页默认按“未读优先、已分类在前”排序，首屏显示 50 条，其余用 **查看更多** 展开；新显示且未分类的文章会在后台自动打标签，完成后自动刷新。

### 2. 导入 PDF

- 在 **我的文库** 选择 **导入 PDF**、**导入文件夹**，或直接把 PDF 拖进窗口。
- 支持递归扫描子文件夹；相同 PDF 会按 SHA-256 去重。
- 导入后自动提取文本/元数据，并尝试 Crossref/OpenAlex/PubMed 补全；缺字段时可回退到 LLM。
- 已有条目可在右侧详情面板的 **PDF** 标签中附加文件。
- 元数据缺失时，详情页会出现提示条；点击 **重新抓取元数据** 可从已附 PDF、DOI 或标题重新补全标题、作者、期刊、DOI、卷期页码等。选中多条时可在右键菜单批量刷新缺失元数据。

### 3. 建立分类

- 在 **分类合集** 新建根分类或子分类，填写描述、双语关键词、同义词和分类指令。
- 右键分类可编辑、新建子分类、启停、重新分类或删除。
- 需要合并时，点击分类树上方的 **合并分类**，勾选 2 个以上分类；弹窗会自动用 LLM 生成名称/描述/关键词，也可手动修改。文献、关键词和子分类会迁移到新分类。

### 4. 配置 AI 并自动整理

1. 打开 **设置 → AI 模型**，填入 OpenAI 兼容地址、模型与 API Key，保存并测试连接。未配置时仍可使用本地分类器。
2. 在 **我的文库 → 未分类** 点击 **LLM 整理未分类**。
3. 设置：
   - **每篇关键词数**：3–20
   - **最多新增类别**：0–20；0 表示只使用现有分类
   - **抽样条数**：仅抽样文献用于提出新类别
   - **发送全文**：默认关闭，只发送题目、摘要和关键词
   - **思考深度**：低 / 中低（默认）/ 高
4. 所有未分类文献都会被处理；AI 分类直接应用，无需逐条人工确认，置信度仅用于展示与排序。进度显示在弹窗、页面横幅、顶部进度条和侧边栏任务列表。

### 5. 查看兴趣画像并筛选订阅文章

1. 打开 **总览**，查看“研究兴趣画像”：雷达图按分类/主题权重绘制，下方是自然语言总结、高频概念和分类亲和度。文库或分类变化后会自动更新；也可点 **更新** 重算，或配置 AI 后点 **AI 优化** 重写叙述与主题。
2. 打开 **发现**，在文章列表上方用 **分类标签** 多选筛选；选中标签后排序会自动切到 **兴趣匹配**，按画像亲和度与标签置信度把最匹配的条目排在前面，每条显示匹配百分比。
3. 右键任意订阅条目，选择 **评价与库内文章的匹配度**：查看综合分、画像匹配、库内相似度、共享分类/关键词和最相似的库内论文；配置 AI 后可点 **AI 深入评价** 获得解读。
4. 在 **设置 → 外观与语言 → 文章显示语言** 中选择原文（默认，不自动翻译）、跟随界面、中文或 English。需要翻译时使用已配置的 AI，译文会缓存；详情页可一键切换原文/译文。

### 6. 阅读与检索

- **双击**带 PDF 的文献行，在内嵌阅读器中连续滚动阅读；支持缩放、适应宽度。阅读器默认按 **适应宽度（占满可用宽度）** 打开，可在 **设置 → 外观与语言 → PDF 阅读器默认缩放** 中改为适应整页或自动。
- 右侧元数据栏可 **收起/显示**；阅读器内右键可 **用系统应用打开 / 在文件夹中显示 / 返回列表**。
- 标记已读/未读只更新当前行状态，**不会立即重排列表**；刷新或重新进入页面后才按当前排序规则排列。
- 在文库顶部搜索框输入标题、摘要、作者、期刊、DOI、关键词或全文；`Ctrl+F` 快速聚焦搜索。作者检索按姓名词元精确匹配，支持 `Tan Chris` 这类倒序、`C S H Tan` 缩写和姓名重音（如 `Par Nordlund` 匹配 `Pär Nordlund`）。
- **AI 助手** 支持总结、比较、趋势、相关文献和库内问答。选中文献后提问，回答会引用真实条目。

### 7. 在 WPS / Word 中引用

1. 打开 **设置 → 文献插件**。
2. 安装/更新 WPS 加载项，或生成 Word manifest 并按提示信任本地证书。
3. 在 WPS Writer / Word 中打开 LiteratureX 任务窗格，搜索文献并插入引用或参考文献表。
4. 引用通过书签跟踪，更换引用格式后可 **Refresh** 重新编号与重排。
5. 若文档中已有 Zotero / EndNote / Mendeley 插入的引用，任务窗格会提示“检测到 … 处引用”，点击 **接管引用** 即可导入文献并转换格式；可在设置中开启 **常驻任务窗格**，让任务窗格随文档自动显示。

### 8. 从网页保存论文

1. 按上面的四步安装浏览器扩展并粘贴 Token。
2. 打开论文详情页，点击工具栏的 LiteratureX 图标，确认标题 / 期刊 / DOI。
3. 点击 **保存到 LiteratureX**；检测到 `citation_pdf_url` 等 PDF 链接时会尝试抓取。
4. 订阅墙或跨域 PDF 抓取失败时，元数据仍会入库，可在应用内下载 OA 版或手动拖入 PDF。

### 9. 备份、恢复与迁移

- **设置 → 数据与备份** 可创建完整备份：数据库（不含明文 API Key）+ 托管 PDF。
- 每 3 天自动创建数据库快照，默认保留最近 1 份；可在「数据与备份」中调整为 1–30 份。
- 备份列表支持逐条 **删除备份**，只删除备份文件，不影响当前数据库。
- 恢复会替换当前数据库和托管 PDF，并在重启前创建安全快照。
- 也可导出 BibTeX / RIS / CSV / JSON；导入同样支持这几种格式。

### AI 模式与隐私

- **自动**：有 API Key 用远程模型，否则本地分类器；**仅 OpenAI 兼容 API**：强制远程；**仅本地启发式**：完全离线。
- Key 只在主进程解密，不进入渲染进程、不写入日志；数据库备份会移除加密 Key。
- 分类与助手默认只发送标题、摘要、关键词和元数据，不发送 PDF 全文；可在设置中显式开启。
- 兴趣画像默认完全本地计算；只有点击 **AI 优化** 时才发送分类/关键词统计与少量样例题名摘要。文章翻译会发送待翻译的标题与摘要，译文仅缓存在本机数据库。
- PDF 渲染、文本提取与阅读器搜索全部由本地 PDFium WebAssembly 完成；PDF 内容不会上传到任何服务。

### 键盘快捷键

| 快捷键 | 功能 |
|---|---|
| `Ctrl+1…6` | 切换总览 / 发现 / 文库 / 分类 / 助手 / 设置 |
| `Ctrl+F` | 聚焦当前页搜索；无搜索框时跳到文库 |
| `Ctrl+,` | 打开设置 |
| `Esc` | 关闭详情面板、阅读器或清空搜索 |
| 双击文献行 | 打开内置 PDF 阅读器 |
| 右键任意列表项 | 打开该条目的操作菜单 |

## 技术栈

| 层 | 技术 |
|---|---|
| 桌面壳 | Electron 45（内置 Node 24.22） |
| 前端 | React 19 + TypeScript + Vite 8 + Tailwind CSS 4 + Radix primitives（shadcn 风格组件） |
| 主进程 | Node/TypeScript 服务层；`contextIsolation` + `sandbox` + preload 类型化 IPC |
| 数据库 | SQLite（`node:sqlite`，零原生模块） + FTS5 + 版本化迁移 |
| PDF | EmbedPDF 2（PDFium WebAssembly；主进程文本提取 + 渲染进程阅读器/搜索） |
| RSS | rss-parser + cheerio |
| AI | OpenAI 兼容 `/chat/completions` + 本地启发式分类器 |
| 测试 | Vitest（单元/集成）+ Playwright（Electron E2E） |
| 打包 | electron-builder（NSIS 安装包 + portable） |

## 快速开始（开发）

本仓库自带便携 Node 引导脚本，不需要管理员权限：

```bat
git clone https://github.com/hcji/LiteratureX.git
cd LiteratureX
python scripts\bootstrap_node.py
set "PATH=%CD%\.tools\node;%PATH%"
npm install
npm run dev
```

首次安装若 Electron 二进制未下载（新版 npm 可能阻止 postinstall）：

```bat
set "PATH=%CD%\.tools\node;%PATH%"
set "ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/"
node node_modules\electron\install.js
```

### 常用命令

```bat
npm run typecheck     # 主进程 + 渲染进程类型检查
npm test              # Vitest 单元/集成测试
npm run test:e2e      # 构建后运行 Playwright Electron E2E
npm run build         # 生产构建（out/）
npm run dist:dir      # 开发验证：只生成 release/win-unpacked，并删除旧安装 exe
npm run release:unpacked  # 同 dist:dir
npm run dist:win      # 正式发布时才生成 NSIS 安装包与 portable exe
```

## 数据位置

默认位于 `%APPDATA%\LiteratureX`：

- `literaturex.db` — SQLite 数据库
- `pdfs/` — 托管 PDF
- `backups/` — 每日自动数据库快照

可通过环境变量覆盖用户数据目录（用于测试/便携）：

```bat
set "LITERATUREX_USER_DATA=E:\LitXData"
```

## 测试

```bat
npm test
npm run test:e2e
```

- 91 个 Vitest 用例：迁移/CRUD、去重、FTS、人工覆盖、PDF 提取、RSS 同步、Crossref 期刊回退源、期刊发现、导入导出、备份恢复、助手兜底、OpenAI 模拟响应、分类合并、智能排序、1 万条性能、1000 篇批量事务、Office/WPS 插件服务、外部引用字段解析与接管、CSL 导入、常驻配置。
- Playwright E2E：分类创建 → PDF 导入 → AI 分类 → 人工纠错 → 全文搜索 → 高级筛选 → RSS 手动订阅同步 → 发现页 50 条分页与按显示范围分类 → 1000 篇批量标已读 / Shift 连选与右键批量 → 重启持久化 → PDF 预览 → 表头排序/内置阅读器 → 助手引用 → 设置/主题/语言 → 插件服务/WPS 安装。
- 1 万条文献性能：FTS 搜索约 5–9ms、分页查询约 2ms（开发机）。

## 已知限制

- 安装包未做代码签名，Windows SmartScreen 可能提示。
- macOS/Linux 代码路径已保持跨平台，但当前只构建/验证 Windows。
- Word 加载项使用本地 HTTPS 自签名证书与 Office.js CDN；需要用户显式信任证书并在 Word 中 sideload manifest。当前环境未安装 Word，未做 Word 内最终交互验证。
- WPS 加载项安装后需要完全重启 WPS；WPS 的企业策略或 `oem.ini` 可能禁用第三方 JS 加载项。
- 浏览器扩展优先使用页面同源请求抓取 PDF；订阅墙、Cloudflare/验证码、跨域 CDN 或浏览器 Cookie 策略都可能导致 PDF 抓取失败，此时保留元数据。Firefox 临时载入的扩展在重启后失效；可通过设置向导安装 AMO 签名的 XPI（未上架商店）以长期使用。
- 扫描版 PDF 不做 OCR；无文本时会标记 `unavailable`。
- 出版社 RSS 形态差异很大，自动发现失败时使用手动 RSS 地址。
- Zotero 客户端文献库整体导入、语义/向量检索为设计好的扩展点，尚未实现；文档内由 Zotero / EndNote / Mendeley 插入的引用可通过 Office / WPS 插件“接管引用”。
- 外部元数据 API 的可用性、限流与返回质量由服务方决定；失败时保留本地提取结果并提示复核。
- 文章翻译依赖已配置的 AI，属于机器翻译，专业术语可能有偏差；译文缓存在本地，首次翻译需要联网并消耗模型额度。未配置 AI 时只显示原文。
- 研究兴趣画像的本地版本基于分类、关键词与摘要的词频统计，不等同于语义向量；AI 优化版本仍受输入统计与模型质量限制。

## 文档

- [WPS / Word 文献插件安装与限制](docs/OFFICE_PLUGIN.md)
- [浏览器扩展（Chrome / Firefox）](docs/BROWSER_EXTENSION.md)
- [GitHub Releases](https://github.com/hcji/LiteratureX/releases)
- [项目网站](https://hcji.github.io/LiteratureX/)

## License

MIT
