# Work / Life 导航预设设计

日期：2026-12-01

## Intent

为程序员、AI Infra / BSP / 全栈 / 产品经理工作场景提供一套 Work 预设，为二次元、二游和独立游戏场景提供一套 Life 预设。两套预设都能独立作为浏览器起始页，用户切换预设后即可获得该场景的搜索入口、常用工具和资料网站。

## Goals / Non-goals

- 优先放高频入口、官方文档和高质量社区，同一预设内不重复收录。
- Work 与 Life 可以重复保留 Google、GitHub、Bilibili 等跨场景入口。
- 以高覆盖为目标，按细分场景扩展模块；优先收录官方文档、主流平台、专业数据库和活跃社区。
- 原 `default.json`、`minimal.json`、`full.json`（现分别为 `default_old.json`、`minimal_old.json`、`full_old.json`）中的链接全部迁入开发或生活预设，重复项只保留一次。

## Constraints

- 将旧 `configs/default.json`、`configs/minimal.json`、`configs/full.json` 分别重命名为 `default_old.json`、`minimal_old.json`、`full_old.json`，文件内的 `name` 也添加 `_old` 后缀，其余旧内容保持不变。
- 新增开发预设 `configs/default.json` 与生活预设 `configs/life.json`，沿用当前配置结构。
- `js/app.js` 的 `presets` 顺序固定为 `default`（开发）、`life`（二次元与游戏）、`default_old`、`minimal_old`、`full_old`，五个入口全部保留。
- 首次启动、没有本地配置或本地配置解析失败时，通过 `fetch("configs/default.json")` 加载新的开发预设；请求失败时才回退到 `app.js` 内置的旧默认数据。
- 加载预设会覆盖当前配置；只修改仓库文件不会影响浏览器已有的 `localStorage`，用户仍需手动加载预设。
- 图标使用 Font Awesome 4.7.0 已有类名；背景先用纯色，避免依赖远程图片。
- 实施时核对最终 URL、搜索参数、ID 和 JSON 语法。

## Approaches

1. **两套全景预设，已选择**：Work 覆盖职业画像，Life 覆盖兴趣画像。切换次数少，单页内容较多，因此通过细分模块、固定顺序和同类聚合管理密度。
2. 五套角色预设：通用开发、AI Infra、BSP、全栈产品、ACG 游戏。聚焦更好，但切换和维护成本更高。
3. 保留旧三入口并新增五套：旧入口仍可用，但八个按钮会增加选择成本。

## Work 预设

名称：`开发`；键：`default`；默认搜索引擎：Google；背景：浅灰蓝；首次启动时的默认预设。

搜索引擎：Google、Bing、Baidu、GitHub。

| 模块 | 计划收录 |
| --- | --- |
| 高频工作台 | GitHub、Stack Overflow、ChatGPT、Gmail、Notion、DeepL |
| 代码托管与 CI/CD | GitLab、Gitee、Codeberg、Gitea、Bitbucket、Git、GitHub Actions、GitLab CI/CD、Jenkins、Conventional Commits |
| AI 助手与模型平台 | OpenAI Platform、Anthropic Claude Docs、Google Gemini API、GitHub Copilot Docs、DeepSeek API Docs、OpenRouter Docs、Modal Docs |
| NVIDIA / CUDA | NVIDIA Developer、CUDA Toolkit Docs、CUDA C++ Programming Guide、NCCL Docs、TensorRT Docs、cuDNN Docs、Triton Inference Server、Nsight Systems、Nsight Compute、NGC Catalog、NVIDIA Dynamo、NVIDIA NIXL |
| AMD / Intel GPU 计算 | ROCm Docs、HIP Docs、ROCm GitHub、oneAPI Overview、oneAPI GPU Optimization Guide、Intel Extension for PyTorch、Intel Gaudi Docs |
| 机器学习框架与模型生态 | PyTorch、JAX Docs、TensorFlow、Triton Language、Hugging Face、Transformers Docs、PEFT Docs、Accelerate Docs、ModelScope |
| 分布式训练 | DeepSpeed、Megatron Core、PyTorch FSDP、TorchTitan、Ray Train |
| LLM 推理与本地运行 | vLLM Docs、SGLang Docs、TensorRT-LLM Docs、LMDeploy Docs、llama.cpp、Ollama、Xinference Docs、NVIDIA NIM |
| AI on Kubernetes | Ray Docs、KubeRay、Kueue、Kubeflow Docs、KServe、NVIDIA GPU Operator、NVIDIA Run:ai |
| MLOps 与数据版本 | MLflow Docs、Weights & Biases / CoreWeave Forge、DVC、LakeFS、Label Studio |
| 云原生与可观测性 | Kubernetes、Docker、Docker Hub、Helm、Argo Workflows、Prometheus、Grafana、OpenTelemetry |
| GPU 监控与性能分析 | NVIDIA DCGM、DCGM Exporter |
| AI 论文、评测与深度内容 | arXiv、Hugging Face Papers、Semantic Scholar、OpenReview、Lil'Log、MLPerf、alphaXiv、SemiAnalysis、LMSYS Blog |
| AI 官方技术博客 | NVIDIA Technical Blog、PyTorch Blog、Hugging Face Blog、vLLM Blog |
| Linux 内核 | Kernel Archives、kernel.org Git、Kernel Documentation、lore.kernel.org、Patchwork、linux-firmware、Kernel Newbies |
| 内核源码阅读与学习 | Bootlin Elixir、Bootlin Docs、Linux Kernel Labs、LWN.net |
| Bootloader 与安全固件 | U-Boot Docs、U-Boot Source、TrustedFirmware、TF-A Docs、OP-TEE Docs、OP-TEE Source |
| DeviceTree 与指令集架构 | devicetree.org、DT Specification、dt-schema、dtc、Arm Developer Documentation、Arm Architecture Reference Manual、Arm Software GitHub、RISC-V International、RISC-V Ratified Specs、riscv-isa-manual |
| 构建系统与发行版 | Yocto Docs、Yocto Git、OpenEmbedded、OpenEmbedded Layer Index、Buildroot、Buildroot Manual、Buildroot GitLab、OpenWrt、BusyBox |
| 交叉工具链与 C 库 | Bootlin Toolchains、Arm GNU Toolchain、crosstool-NG、musl libc、glibc |
| 模拟、调试与烧录 | QEMU、QEMU Docs、OpenOCD、flashrom、dfu-util、imx-mkimage、rkdeveloptool |
| 芯片厂商与 BSP | NXP Documentation、NXP i.MX Linux BSP、nxp-imx GitHub、TI Processor SDK Linux Docs、TI GitHub、Rockchip Open Source Wiki、rockchip-linux GitHub、Qualcomm Linux、Qualcomm Linux Yocto Docs、Qualcomm GitHub、Raspberry Pi Documentation、raspberrypi/linux、STM32MPU Wiki、STMicroelectronics GitHub、NVIDIA Jetson Docs |
| Web 标准与开发基础 | MDN、Can I Use、WHATWG HTML、TC39 / ECMAScript、web.dev、TypeScript、现代 JavaScript 教程、CSS-Tricks、Smashing Magazine、W3Schools(Global)、菜鸟教程 |
| 前端与全栈框架 | Vue、React、Angular、Svelte、Nuxt、Next.js、Astro、TanStack、shadcn/ui |
| JavaScript 运行时与构建 | Node.js、Deno、Bun、Vite、webpack、esbuild、Rspack、Rollup、npm |
| CSS 与界面资源 | Tailwind CSS、UnoCSS、Cubic-Bezier、Google Fonts、iconfont、Dribbble、Behance |
| 后端框架 | Express、NestJS、Django、FastAPI、Spring、Laravel |
| 数据库与 ORM | PostgreSQL、Redis、MongoDB、Prisma、Supabase、SQLite、ClickHouse |
| API 与开发协作 | Postman、Apifox、Hoppscotch、Bruno、Swagger / OpenAPI |
| 云部署 | Vercel、Netlify、Cloudflare Developers、AWS、阿里云、Google Cloud、腾讯云 |
| 产品设计与协作 | Figma、FigJam、Mobbin、Awwwards、Excalidraw、draw.io、Miro、ProcessOn、tldraw、Mermaid、Linear、Jira |
| 产品分析与 PM 社区 | Product Hunt、PostHog、Amplitude、Hotjar、Canny、Mixpanel、Maze、人人都是产品经理、PMCAFF、36氪、极客时间、少数派、三节课 |
| 技术社区与算法 | Hacker News、掘金、V2EX、SegmentFault、LeetCode(CN)、Codeforces、洛谷、开源中国 |
| 学术与在线教育 | Google 学术、中国大学 MOOC、中国知网、超星学习通、知到、学信网、研招网 |
| 翻译、开发工具与镜像 | Google 翻译、Google 翻译(CN)、百度翻译、有道翻译、Regex101、crontab.guru、IT-Tools、transform.tools、jwt.io、在线工具、IP 查询(ZX/NEU)、清华镜像、USTC 镜像、SpeedTest、GLaDOS、Carbon、Squoosh、Photopea |
| 邮箱 | Outlook、QQ 邮箱、网易邮箱、ProtonMail；Gmail 只在高频工作台保留 |
| 我的网站 | Jimmy's Blog、Jimmy's Wiki、Jimmy's Forum、Jimmy's Toolbox、Jimmy's Image |

设计取舍：Work 覆盖 AI 模型平台、NVIDIA / AMD / Intel 计算栈、训练与推理、AI on Kubernetes、MLOps、论文评测，以及 Linux 内核、启动固件、DeviceTree、Arm / RISC-V、Yocto / Buildroot、工具链、调试烧录和主流 SoC 厂商。全栈与产品部分覆盖 Web 标准、主流框架、数据库、API、云部署、设计协作、产品分析和中文 PM 社区。已知维护停滞或关闭的项目不纳入，例如 Hugging Face TGI、Neptune.ai、Papers with Code、Colossal-AI 和 Horovod。

## Life 预设

名称：`二次元与游戏`；键：`life`；默认搜索引擎：Google；背景：深色靛紫。

搜索引擎：Google、Bing、Baidu、Bilibili。

| 模块 | 计划收录 |
| --- | --- |
| 番剧与正版观看 | Bilibili、哔哩哔哩番剧、AcFun、巴哈姆特动画疯、Crunchyroll |
| 动画数据库与资讯 | Bangumi、MyAnimeList、AniList、AniDB、萌娘百科、Anime News Network、yuc.wiki、Comic Natalie、巴哈姆特 GNN |
| 漫画与轻小说 | 哔哩哔哩漫画、少年 Jump+、コミック DAYS、BookWalker、MangaUpdates、小説家になろう、カクヨム、SF 轻小说 |
| 二游综合社区 | 米游社、HoYoLAB、TapTap 国内版、TapTap 国际版、GameKee、NGA、巴哈姆特、库街区、BWIKI |
| 二游 Wiki | 观测枢、原神 BWIKI、星穹铁道 BWIKI、绝区零 BWIKI、PRTS、鸣潮 Wiki、碧蓝航线 BWIKI、少女前线 GFwiki、FGO Wiki、基沃托斯古书馆、Blue Archive Wiki |
| 独立游戏与商店 | Steam、itch.io、GOG、Epic Games Store、IndieDB、Game Jolt、Newgrounds、DLsite |
| 游戏资讯与开发社区 | indienova、机核 GCORES、游研社、TIGSource、Game Developer、GDC、r/gamedev、Alpha Beta Gamer、GitHub |
| 游戏评测、数据与折扣 | Metacritic、OpenCritic、SteamDB、SteamCharts、HowLongToBeat、GG.deals、IsThereAnyDeal、Backloggd |
| 游戏引擎与关卡工具 | Godot、Unity、Unreal Engine、LDtk |
| 美术、素材与音频 | Aseprite、Krita、Blender、Kenney、OpenGameArt、Lospec、Game-icons.net、Freesound、Poly Haven、Mixamo |
| 日常社交与创作社区 | 知乎、YouTube、X/Twitter、Facebook、Telegram、Pixiv |
| 生活与消费 | 网易云音乐、淘宝、闲鱼、京东、苏宁易购、亚马逊国际、小米商城、小米社区、中国电信、Apple |
| 云盘 | iCloud、Dropbox、OneDrive |
| 我的网站 | Jimmy's Blog、Jimmy's Wiki、Jimmy's Forum、Jimmy's Toolbox、Jimmy's Image |

设计取舍：Life 覆盖正版观看、作品数据库、二游综合社区与主流单游 Wiki、独立游戏发现与开发、评测折扣和创作素材。部分单游 Wiki 与地区限定平台需要在实施时复核可访问性；Newgrounds 含成人内容分区，保留是因为它仍是独立游戏与动画的重要历史社区。

## 旧预设迁移

旧 `default_old.json` / `full_old.json` 的相同链接只迁移一次，`minimal_old.json` 的 GitHub 和 Gmail 已包含在 Work 高频入口中。新网站不会覆盖旧链接的迁移名额；同一网站只保留一个入口。

### 默认迁入 Work

| 旧模块 | 保留内容 | 新位置 |
| --- | --- | --- |
| 代码 | GitHub、Gitee 码云、GitLab、SegmentFault、Stack Overflow、LeetCode(CN)、W3Schools(Global)、菜鸟教程、Linux Kernel | 高频工作台、代码托管与 CI/CD、Web 标准与开发基础、Linux 内核、技术社区与算法 |
| 学习 | Google 学术、中国大学 MOOC、中国知网、超星学习通、知到 - 智慧树、学信网、研招网 | 学术与在线教育 |
| 邮箱 | Outlook、Gmail、QQ 邮箱、网易邮箱、ProtonMail | 高频工作台、邮箱 |
| 工具 | Google 翻译、Google 翻译(CN)、百度翻译、在线工具、IP 查询(ZX/NEU)、镜像站(THU)、镜像站(USTC)、SpeedTest、GLaDOS | 翻译、开发工具与镜像 |
| 本人网站 | Jimmy's Blog、Jimmy's Wiki、Jimmy's Forum、Jimmy's Toolbox、Jimmy's Image | 我的网站 |

### 默认迁入 Life

| 旧模块 | 保留内容 | 新位置 |
| --- | --- | --- |
| 日常 - 国内 | 知乎、Bilibili、AcFun、网易云音乐、Bangumi、SF 轻小说、小米社区 | 番剧与正版观看、动画数据库与资讯、漫画与轻小说、日常社交与创作社区、生活与消费 |
| 日常 - 国外 | YouTube、X/Twitter、Facebook、Telegram、Pixiv、iCloud、Dropbox、OneDrive | 日常社交与创作社区、云盘 |
| 购物 | 淘宝、京东、苏宁易购、亚马逊国际、小米商城、Steam、中国电信、Apple、DLsite | 生活与消费、独立游戏与商店 |
| 本人网站 | Jimmy's Blog、Jimmy's Wiki、Jimmy's Forum、Jimmy's Toolbox、Jimmy's Image | 我的网站；与 Work 重复是有意保留，避免切换场景后丢失个人入口 |

### 旧链接完整性

旧预设中的所有链接都已列入上述迁移清单，不再设置暂缓迁移组。新清单可以调整模块归属和显示顺序，但实施完成后必须逐项检查旧链接没有遗漏。旧 JSON 文件继续保留，作为历史快照和迁移核对依据。

## Builder Calls

- 按细分主题组织高覆盖清单，不设置固定链接数量上限；同一模块优先放同类型网站，避免无规律堆叠。
- 优先使用官网和官方文档；外部站点只做地址与可访问性抽查，不承诺网络区域可用性。
- `selectedSearchEngineId` 指向各预设的 Google；模块 ID 从 1 递增，链接 ID 在模块内从 1 递增。
- 更新 `configs/codemap.md` 和根 `codemap.md` 中与预设数量、入口相关的说明。
