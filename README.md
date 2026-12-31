<div align="center">

# 琉璃 Liuli

**把 DSH 客户端的「琉璃」视觉语言搬到 QQNT 上的主题插件（SnowLora 版）**

[![SnowLora](https://img.shields.io/badge/SnowLora-0.3.0%2B-7c6ce6?style=flat-square)](#)
[![QQ](https://img.shields.io/badge/QQ-9.9.36%20%28Win%29-1d9bf0?style=flat-square)](https://im.qq.com/)
[![license](https://img.shields.io/badge/license-MIT-green?style=flat-square)](#)

<img src="https://count.getloli.com/get/@qqnt-liuli-theme?theme=gelbooru" alt="访问计数" />

</div>

> LiteLoaderQQNT 版在 [liteloader 分支](https://github.com/LilycleHeart/qqnt-liuli-theme/tree/liteloader)，安装器见 [LiteLoader 安装器发布页](https://github.com/LilycleHeart/qqnt-liuli-installer/releases/latest)。

---

> 从壁纸取色，用 Material Color Utilities 派生整套 M3 配色，给 QQNT 换上一层会跟着壁纸呼吸的磨砂玻璃外观。

本仓库的 main 分支是 **SnowLora 版**：由 SnowLora 外部注入，不修改 QQ 安装文件，插件在 QQ 设置 → SnowLora 页管理。

> [!IMPORTANT]
> 只在 **Windows 版 QQ 9.9.36** + **SnowLora 0.3.0 及以上**上开发和测试，其它版本不保证兼容。

## 预览

<div align="center">

<img src="https://raw.githubusercontent.com/LilycleHeart/qqnt-liuli-theme/liteloader/assets/screenshots/chat.jpg" alt="聊天界面实机截图" width="760" />
<br/>
<sub>实机截图（名字、消息、头像为演示内容）</sub>

<br/><br/>

<img src="https://raw.githubusercontent.com/LilycleHeart/qqnt-liuli-theme/liteloader/assets/screenshots/settings.jpg" alt="设置页实机截图" width="560" />

<br/>
<sub>图为 LiteLoader 版。SnowLora 版的新版面板位于 QQ 设置 → 琉璃。</sub>

</div>

## 功能

| 功能 | 说明 |
|---|---|
| **动态色板** | 从壁纸取色，用 Material Color Utilities 派生整套 M3 配色，亮/暗跟随 QQ；「配色」里可以指定强调色、选中项、自己和对方的气泡各用哪种角色 |
| **磨砂玻璃** | 会话列表、详情栏、弹层、右键菜单都是壁纸上的半透明材质 |
| **聊天气泡** | 普通消息支持 TG、原版、TIM，可调气泡大小、最大宽度和昵称显示。QQ 个性气泡保留原生布局、动画、透明区域和正文样式，不参与琉璃的头像合并或 Markdown 渲染。气泡外的昵称和头衔仍跟随琉璃的显示设置 |
| **消息入场** | 上滚加载的历史消息直接显示。正常切换会话、停在底部收到新消息时保留入场动效，动态表情和个性气泡仍按 QQ 原样播放 |
| **消息文字** | 正文、昵称、头衔字号分别设置；昵称不超过正文大小，长昵称在消息范围内省略 |
| **滚动时间提示** | 默认关闭，保留 QQ 原生时间标签；开启后原生时间标签隐藏且不占空间，滚动停止 350 ms 才更新顶部时间 |
| **置顶分组** | 置顶会话合为可折叠的一组，显示数量，支持可选强调色；选中态保留完整圆角 |
| **我的壁纸** | 导入本地图片、视频或选取小红车项目，收藏、混排、拖动排序，按顺序或随机轮换。每张可单独调整画面 |
| **视频壁纸** | 静音循环，支持播放速度、失焦、最大化、全屏、其他应用音频、休眠、隐藏窗口和滚动策略，可按应用设例外 |
| **Wallpaper Engine** | 可跟随当前桌面、从本地库选取或定时轮换。网页和场景可交给已运行的小红车渲染，主窗口显示实时画面 |
| **网络壁纸** | 可用 HTTPS 图片接口立即更换壁纸，或按分钟自动更换。获取失败时保留当前壁纸 |
| **Markdown 行内渲染** | `` `代码` ``、`**粗体**`、`*斜体*`、`~~删除线~~`、`\|\|剧透\|\|`（移植自 BetterQQNT） |
| **@ 高亮** | @我 / @全体成员 暖色淡底，@别人 品牌色 |
| **名字颜色** | 统一用 MCU 派生的第三色（tertiary），和主题同源又一眼可分 |
| **消息入场** | 打开会话时级联浮入，新消息单条浮入（遵守系统「减少动画」） |
| **自定义字体** | 设置页「文字」里填本机已安装的字体名，留空回默认 |
| **布局自定义** | 效率模式支持悬浮标题栏和导航栏。经典模式默认使用可自定义的底部导航，可切回原版左侧栏。支持右键菜单图标和排序、悬浮或原版输入框、工具按钮排序以及侧栏分区显隐 |
| **卡片用浏览器打开** | 点 B 站、腾讯文档等「QQ小程序」卡片时不再走 QQ 内置的打开逻辑，改取卡片里的网页链接用默认浏览器打开；同时装了 QQ 增强时也会优先使用琉璃的处理 |
| **设置面板** | 「外观 / 壁纸 / 配色 / 布局 / 文字 / 诊断」六个分区：材质模糊、不透明度、泛光、阴影、亮色与暗色主题遮罩、壁纸与适应模式、布局及字体等 |
| **导出诊断包** | 「诊断」分区把运行环境、主题资源、日志、UI/壁纸状态打成 zip，附带「打开文件夹」和最近错误列表 |

## 安装

### 方式一：琉璃套件版安装器

在[套件发布页](https://github.com/LilycleHeart/qqnt-liuli-theme/releases/tag/v1.3.5%2Bsnowlora.47) 下载 `SnowLora-Liuli-Installer-2.0.0.exe`，一次装好加载器 SnowLora 和琉璃主题。

### 方式二：从本地安装

在本仓库 [Releases](https://github.com/LilycleHeart/qqnt-liuli-theme/releases) 下载 `qqnt-liuli-theme-<版本>.zip`（SnowLora 版的 release tag 形如 `v1.3.5+snowlora.2`），到 QQ 设置 → SnowLora → 插件管理 → 本地安装，选择 zip 文件。

### 方式三：在线安装

在 QQ 设置 → SnowLora 中点击「刷新插件市场」，找到「琉璃主题」后安装或更新。套件使用[公开插件索引](https://github.com/LilycleHeart/snowlora-plugins/blob/main/plugins.json)。若当前设置页无法获取清单，可按方式二从本地安装。

### 手动放置（开发者）

把本仓库文件复制到 SnowLora 目录下的 `assets/qqnt-liuli-theme/`，确认 `snowlora-plugin.json` 里规则的 `script` 指向 `load.js`，重启 QQ。

## 设置入口

QQ 设置 → **琉璃**。

点右上角搜索或按 **Ctrl + K**，输入“暂停”“侧边栏”“隐藏昵称”等关键词，按方向键选择并回车跳到对应位置。外观页可预览亮色、暗色或跟随 QQ。重置材质只影响玻璃和遮罩，重置整个主题也会保留本地库、收藏及播放列表。

### 经典模式底部导航

QQ 经典模式默认使用可自定义的底栏。已保存的导航选择和按钮排列会保留。要切换位置，请在「QQ 设置 → 琉璃 → 布局 → 经典底栏」选择「底部」或「左侧（原版）」。此设置不改变 QQ 的效率模式或聊天气泡风格。

切换消息、联系人等主页面时，效率模式的左右两栏会一起沿导航顺序上下滑入，悬浮和固定侧栏都支持。经典底栏则按按钮的排列方向左右切换。两种模式下，选中底色都会跟随入口移动。展开或收起底栏时常驻行保持原位，额外入口在上方渐显或淡出。开启系统的「减少动态效果」后直接切换。

**右键点击底栏**即可打开「自定义底栏」，也可以在琉璃设置里搜索「经典底栏」。拖动按钮所在的行，或聚焦拖动柄后按 ↑、↓ 排序。修改即时生效并保存，点「完成」、点面板外或按 Esc 关闭。按住 Ctrl 再右键可保留 QQ 原来的右键操作。

- **常驻**将按钮放在底栏。可设置 3–6 个常驻名额，满额时新选的按钮会替换最后一个常驻项。窗口变窄时放不下的入口会自动收起。
- **收起**将按钮放到箭头展开区，窗口变宽后仍保持收起。按 Esc 可收回展开区。
- **隐藏**让按钮从底栏和展开区一起消失。要恢复时，重新选择「常驻」或「收起」。至少保留一个常驻入口。

「添加快捷入口」列出当前 QQ 提供的其他工具，例如文件、收藏和调色盘。底栏使用原生按钮，普通点击和未读角标照常工作。经典底栏与左侧栏的排序和显隐分别保存。切回「左侧（原版）」后，底栏单独添加的工具不会出现在侧栏。

### 隐藏聊天昵称

在「布局 → 聊天消息」打开「隐藏非文字消息的昵称」后，单独发送的 QQ 原生大表情、行内表情、表情包等非文字消息会隐藏昵称、头衔和管理员等身份标签。带文字或引用的消息仍按原来的分组规则显示发送者。

打开「始终隐藏昵称」后，首条文字和图文混排也会隐藏发送者行，头像、引用和转发预览仍保留。关闭后恢复之前设置的非文字消息、群头衔和身份标签偏好。

### 我的壁纸

1. 在「壁纸 → 我的壁纸」中批量导入文件、选择文件夹或直接拖入图片和视频。导入在本机保存副本，按内容去重。最多 500 项、合计 2 GiB，单个图片上限 32 MiB，视频上限 100 MiB。移除副本不会删除原文件。
2. 在「小红车」里浏览已下载的项目，选择显示器的活动列表或小红车里保存的命名列表。支持网格或列表、搜索、类型筛选、排序和分页。点开预览后可直接应用，也可以收藏或批量加入播放列表。
3. 在「播放列表」内新建、重命名或复制列表。本地文件与小红车项目可以混排。默认顺序下拖动项目，或聚焦后按 Alt + 方向键移动。小红车项目只保留引用。条目缺失时可刷新或从列表移除，不会改动小红车订阅。
4. 在「自定义轮换」中选择本地、收藏或自建列表，设置顺序或随机不重复。可以手动切换上一张和下一张，或设定 1–10080 分钟的间隔。自定义轮换、小红车自动同步和网络定时换图互斥。

「壁纸调节」支持亮度、饱和度和模糊。视频另有 0.5 到 2 倍速。预览满意后保存，从库里再次选择同一项会恢复其显示方式和调整值。直接选择的单个文件可用预览上的爱心加入收藏。

### 视频播放设置

在「壁纸 → 视频播放设置」设置其他程序处于前台、最大化、全屏或播放音频时的行为，也可单独设置窗口隐藏、屏幕休眠和滚动。默认失焦时继续播放，其他程序最大化时按显示器暂停，全屏时暂停所有，其他程序播放音频时保持运行，锁屏或屏幕关闭时释放视频，QQ 隐藏时暂停。

按显示器暂停只在前台应用与 QQ 主窗口同屏时触发。暂停保留当前帧，停止会释放视频并显示海报，恢复时从头播放。系统开启减少动态效果时只显示海报。应用规则按程序名匹配，例如 `game.exe`，更具体的条件优先。多个独立条件同时触发时，停止优先于暂停。

只有主窗口使用视频且规则需要时，宿主才会启动一个隐藏的 Windows PowerShell 辅助进程。它在本机读取必要的前台窗口状态、显示器状态和音频输出活动，无需录制音频，不传送窗口标题或应用路径。关闭检测需求或退出后自动清理。系统限制检测时，焦点、隐藏和最小化等基础规则仍可工作。

### Wallpaper Engine（小红车）

在「壁纸 → Wallpaper Engine」点右上角「检测」，再点选来源和显示器。自动同步默认关闭，点加减按钮可切换常用间隔，也可以直接输入 1–10080 分钟。读取时可以取消，先前的壁纸会保留。

| 来源 | 操作 |
| --- | --- |
| 当前桌面 | 点「立即同步」读取一次，或开启「自动同步」定时检查。壁纸未变化时跳过重复导入。 |
| 播放列表 | 从所选显示器在 Wallpaper Engine 中使用的播放列表里随机抽取。 |
| 本地壁纸库 | 从 Steam 创意工坊已下载项目和自制项目里抽取。可选项目多于一个时避免连续重复。 |

随机模式可点击「随机换一张」或开启「定时随机」。琉璃只改变 QQ 背景。选用本地文件或网络壁纸会暂停小红车同步。

小红车运行时优先通过[官方命令行接口](https://help.wallpaperengine.io/zh/functionality/cli.html)的 `getWallpaper` 读取当前项目。如果接口不可用，或部分版本对不同显示器返回同一主屏路径，琉璃会尝试使用所选显示器上一次保存的配置，界面标注「本地配置」。这时播放列表可能已经切换，结果不一定与桌面实时画面相同。

本地项目图片会转为静态壁纸。支持 100 MiB 以内、客户端可解码的 MP4 或 WebM 视频，主窗口静音循环，其他窗口显示首帧。预设及无法播放的视频使用项目预览图，清晰度取决于原作者提供的预览。应用类壁纸不参与抽取。读取失败会保留当前 QQ 壁纸。

#### 网页与场景

在 Windows 上运行 Wallpaper Engine 2.8 或更高版本。在「壁纸 → Wallpaper Engine → 动态渲染」选择播放方式，然后从壁纸库点开可信的网页或场景，选择「设为壁纸」，也可以选择「当前桌面」并同步一次。升级前选过的预览图需要重新选择一次。

| 选项 | 主窗口效果 |
| --- | --- |
| 静态预览（默认） | 仅显示项目预览图，不运行项目。 |
| 自动选择 | 小红车运行时以 960 × 540、最高 24 帧/秒播放。未运行时保留预览图，主窗口可见时每分钟再检测一次。 |
| 原生动态 | 以 1280 × 720、最高 30 帧/秒播放。小红车未运行时保留预览图，启动后可重新选择项目。 |

动态模式使用小红车的 `playInWindow` 打开专用的屏幕外窗口。QQ 仅接收该窗口的视频轨道，网页脚本由小红车执行。项目本身可能联网、发声或占用额外显卡资源，请只选择可信项目。琉璃不会主动启动未运行的小红车，也不会修改桌面选择或全局静音设置。

播放沿用壁纸的填充方式、模糊、亮度和滚动暂停策略。滚动暂停时小红车仍可继续渲染。主窗口隐藏、切换壁纸或停止播放时会关闭专用窗口。未获得可用画面、系统限制窗口采集或启用减少动态效果时使用预览图。独立聊天、迷你窗等其他窗口，以及随机和定时轮换选中的场景与网页，均使用预览图。

### 本地预览与裁剪

把图片或视频拖进顶部预览区，或点「选择图片或视频」。点击缩略图可以放大预览。静态图片选「填充」后可裁剪，拖动或按方向键移动选区，按 + / − 调整大小。回车保存，Esc 取消。适应和拉伸模式保留已保存的选区，切回填充时再生效。

### 迷你窗壁纸

点迷你窗顶部的设置图标，三条滑条依次调节内容透明度、背景透明度和壁纸模糊度。开启面板最下方的「跟随聊天壁纸」后即可调节模糊度。开关默认关闭，与「QQ 设置 → 琉璃 → 壁纸」中的「迷你窗跟随聊天壁纸」同步。

迷你窗沿用聊天壁纸的裁剪、适应模式、亮度和饱和度，视频显示首帧。模糊度单独保存，范围为 0–24 px，默认 8 px，调到 0 可看清原图。它只作用于圆角窗口内的壁纸，不影响聊天窗口、按钮或「外观 → 材质模糊」。关闭再开启壁纸会保留上次的模糊度。

QQ 原来的「内容透明度」和「背景透明度」仍可分别调节。「背景透明度」在最左侧时，底色和壁纸都完全透明，向右拖动即可显示。

### 网络壁纸

在「壁纸 → 网络壁纸」填写公网 HTTPS 接口，点击「立即更换」。支持 JPEG、PNG、WebP 直图、跳转和返回图片地址的 JSON（如 `{"data":{"url":"https://example.com/photo.jpg"}}`）。图片上限 8 MiB，自动更换默认关闭，间隔可设为 1–10080 分钟。选择本地图片或视频会暂停自动更换。

地址保存在本机。仅使用信任的服务，避免填写含口令或 API 密钥的地址。刷新会向接口和图片服务器发出请求，下载不使用 QQ 的登录凭据。可点击「清除地址」停止自动更换并删除已保存的接口地址。

## 与 LiteLoader 版的差异

- **宿主接口**：读资源、开外部链接、导诊断包走 SnowLora 的宿主通道（`window.LiuliHost`），不再用 LiteLoader 的 preload / `contextBridge`；设置项存在 localStorage。
- **设置面板**：挂在 QQ 设置窗的「琉璃」导航页里，不再使用 LiteLoader 的设置窗口组件；标题栏也不放主题齿轮。
- **多窗口**：按 QQ 界面路由区分主窗、聊天、资料和设置。空白池窗等待进入实际页面，托盘、登录、截图、通话与共享页面跳过主题，迷你窗保留原生透明效果。
- **日志与诊断**：SnowLora 没有 LiteLoader 的 `plugin.log` 机制，主进程日志轮转不适用；诊断包由 SnowLora 侧的 `diagnostics.cjs` 生成，格式与 LiteLoader 版 main/diag.js 不同。
- **壁纸比例**：沿用 SnowLora 适配版的 `primeImageRatio` + boot 前解码，未重复移植 LiteLoader 版的对应修复。
- **版本号**：形如 `<LiteLoader 版版本>+snowlora.N`（如 `1.3.5+snowlora.2`），前半段对应 LiteLoader 版的功能基线。

## 目录结构

```
snowlora-plugin.json  插件清单：id、版本、minSnowLora、窗口规则（script 指向 load.js）
load.js               主进程侧：窗口选择、注入时机、按 wc 串行注入、日志
diagnostics.cjs       宿主诊断：收集环境/资源/日志/UI 状态，导出 zip
window-state.cjs      记住 QQ 设置窗的位置
resources.cjs         预读 CSS 与 renderer 脚本，注入时一并交给渲染侧
we-discovery.cjs      Wallpaper Engine 官方接口、显示器与 Steam 库发现
we-library.cjs        本机项目校验、播放列表与随机选择
we-live.cjs           主窗口的动态播放会话和生命周期
we-popout.ps1         验证小红车进程，管理指定名称的屏幕外窗口
renderer/we-live.js   主窗口专用视频流、首帧校验与异常回退
wallpaper-engine.cjs  按窗口分块读取受限媒体及预览图
renderer/wallpaper-engine.js  小红车设置、同步和导入
remote-wallpaper.cjs  网络壁纸请求、地址校验与下载限制
renderer/remote-wallpaper.js  网络壁纸设置、定时和跨窗口同步
zip.cjs               诊断包的 zip 打包
renderer/index.js     注入 CSS、路由作用域、动态色板、布局修补、Markdown、@ 高亮、入场、设置面板
renderer/host.js      宿主桥：selfUid / openExternal / diagExport / diagOpenPath
renderer/qq.js        QQ 内核与消息数据访问
renderer/color-roles.js  配色角色（强调色、选中项、气泡等）
renderer/layout-custom.js 布局自定义
renderer/ark-external.js  「QQ小程序」卡片改用外部浏览器打开
renderer/motion.js    消息入场动画
renderer/diag.js      渲染进程诊断：启动标记、错误环形缓冲、壁纸状态
assets/               各层 CSS、MCU（mcu.js）
```

## 滚动性能验收

每轮回归都包含真实 QQ 消息区的极限速度持续向上滚动。先阅读[滚动测试规范](dev/SCROLL-TESTING.md)。本机 ll-cdp 已启用且正在显示测试会话时，用 `node dev/qq-extreme-scroll.cjs` 跑标准场景；视频壁纸滚动暂停对比加 `--video-ab`。短甩或往返滚动只作补充。

## 诊断包

QQ 设置 → 琉璃 →「诊断」分区：可勾选是否包含聊天窗口截图（默认不勾），点「导出诊断包」，旁边的「打开文件夹」定位到 zip；「最近错误」列表可展开查看本次启动捕获的错误和警告。

包里是运行环境、主题资源、日志、UI 与壁纸状态；不含聊天记录。

## 发布

```bash
node <snowlora-plugins>/tools/pack-plugin.mjs . --repo LilycleHeart/qqnt-liuli-theme
gh release create "v<版本>" --repo LilycleHeart/qqnt-liuli-theme --latest=false "dist/qqnt-liuli-theme-<版本>.zip"
```

使用 `--latest=false` 可以保留当前默认发布页。发布纯插件包时，保留带套件安装器的下载入口。

发布后，将 `dist/*.index-entry.json` 中的条目更新到[套件的插件索引](https://github.com/LilycleHeart/snowlora-plugins/blob/main/plugins.json)，并按[上架说明](https://github.com/LilycleHeart/snowlora-plugins/blob/main/docs/submit.md)校验下载包。另行维护的 [SnowLuma 插件索引](https://github.com/SnowLuma/snowlora-plugins) 需要单独同步。

## 致谢

感谢 [MliKiowa](https://github.com/MliKiowa) 开发的 [SnowLora](https://github.com/SnowLuma/SnowLora) 加载器，以及 [SnowLuma](https://github.com/SnowLuma) 的维护工作。SnowLora 提供了本项目运行所需的加载与窗口注入能力，是 SnowLora 版的重要基础，采用 MIT 许可。

完整贡献说明见 [贡献者](CONTRIBUTORS.md)。

## 问题反馈

到 [Issues](https://github.com/LilycleHeart/qqnt-liuli-theme/issues) 提。请先确认 QQ 是 9.9.36、SnowLora 是 0.3.0 以上，并附上设置页导出的诊断包（不含聊天内容）。
