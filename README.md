# Spine Lab

把 Spine 工程拖进窗口，立即预览动作、播放速度、骨骼和皮肤换装。桌面版基于 **nsh.dev 0.6.1 + GPUI Kit 0.10.0**，Web 版使用同一套预览器，不需要 TSX、React 或前端构建器。桌面端、nsh 原生组件和 Web 界面默认统一使用白色主题。

![Spine Lab 演示：拖入工程、切换动作、即时换装](assets/demo.webp)

在线版本：<https://spine.gakaki.com/>

## 能做什么

- 把 `.spine` 文件或整个工程文件夹拖进桌面窗口，自动扫描同目录及子目录中的导出素材。
- 自动识别 `.json` / `.skel`、`.atlas.txt`、PNG / WebP / JPEG 纹理，一个文件夹里有多个角色时全部列出。
- 一键切换动作、循环播放、暂停、拖动时间轴、调节速度、慢动作和骨骼标记。
- 自动列出全部皮肤，点击即可换装；默认皮肤会正确初始化。
- 缩放、拖动画面、适应窗口、透明背景和网格背景。
- Web 版支持“选择文件夹”、拖入文件夹或拖入多个导出文件；静态站点可放在任意子目录。
- macOS 和 Windows 共用同一份 Rust/GPUI 代码；窗口内嵌 WebGL Spine 预览器。
- 白色主题覆盖主工作区、动作/皮肤面板、状态栏、弹窗和空状态，不依赖系统深色模式。

## 界面

Web 版主界面：

![Spine Lab Web 版主界面](assets/screenshot-web.webp)

切换动作与换装：

![切换 move 动作并换成 yuanpi 皮肤](assets/screenshot-actions.webp)

Web 版只选择单个 `.spine` 文件时，会提示还需要同目录的导出文件和纹理：

![Web 版单个 .spine 文件提示](assets/screenshot-spine-hint.webp)

桌面版主窗口。桌面版隐藏了网页顶栏，使用 GPUI Kit 原生标题栏和拖放区：

![Spine Lab 桌面版主窗口](assets/screenshot-desktop.webp)

## 安装与使用

从 [GitHub Releases](https://github.com/gakaki/spine-lab/releases/latest) 下载最新安装包。

### macOS

1. 下载 `SpineLab-*-macos-arm64.dmg` 并打开。
2. 把 `SpineLab.app` 拖到“应用程序”。
3. 首次打开若被 Gatekeeper 拦截，右键应用并选择“打开”。
4. 把 `.spine` 文件或整个工程文件夹拖进窗口。

支持 Apple Silicon（arm64）、macOS 14+。安装包为 ad-hoc 签名，未公证。

### Windows

![Spine Lab Windows 安装向导](assets/screenshot-windows-setup.webp)

原生 Windows 安装。

1. 下载 `SpineLab-*-windows-x64-setup.exe`，双击并按向导安装。
2. 安装程序会创建桌面和开始菜单快捷方式，并按需安装 VC++ 运行库与 WebView2。
3. 启动后把 `.spine` 文件或整个工程文件夹拖进窗口。

支持 64 位 Windows 10/11。也可以下载 `SpineLab-*-windows-x64.zip` 便携版，解压后运行 `spine-lab.exe`。

安装包未签名，SmartScreen 可能提示“未知发布者”；核对 Release 中的 SHA-256 后选择“仍要运行”。

### Web

直接打开正式站点：<https://spine.gakaki.com/>

本地开发：

```sh
python3 -m http.server 4173 --directory web
```

打开 `http://127.0.0.1:4173/`。也可以把 `web/` 部署到任意静态站点、CDN 或 GitHub Pages 子目录，所有资源路径都是相对的。

更新 Cloudflare 正式站点：

```sh
bash packaging/web/build.sh
wrangler deploy
```

Cloudflare 配置在 `wrangler.jsonc`，使用 Workers 静态资源部署，并绑定自定义域名 `spine.gakaki.com`。

浏览器安全模型不能从一个单独的 `.spine` 文件读取同目录的导出文件，所以 Web 版请选择整个文件夹；桌面版可以只拖 `.spine`，由原生端扫描父目录。

## Spine 素材要求

`.spine` 是 Spine 编辑器工程文件，运行时真正读取的是导出文件，例如：

```text
character/
├── character.spine
└── export/
    ├── character.json       # 或 character.skel
    ├── character.atlas.txt
    └── character.png
```

当前测试素材使用 Spine 4.2.43 导出，运行在官方 Spine 4.3 WebGL runtime 上。动作、皮肤、atlas 页和纹理命名都从导出文件自动读取。

载入 4.2 JSON 时会自动把旧式 `ik` / `transform` / `path` 约束转换为 4.3 runtime 的统一 `constraints` 结构，因此带有 IK、跟随变换和换装皮肤的旧工程也可以直接预览。载入失败时会完整卸载当前骨架、纹理、动作与皮肤，再显示空白状态，不会把旧角色残留在提示层下方。

## 构建与测试

要求 Rust 1.97+。macOS 构建需要 Xcode Command Line Tools；Windows 构建需要 MSVC Build Tools 和 WebView2。

```sh
# 直接运行桌面版，并自动载入一个工程
cargo run -- "/path/to/spine-project"

# 测试、格式和 lint 门禁
cargo test --lib --locked
cargo fmt --all -- --check
cargo clippy --all-targets --locked -- -D warnings

# 生成安装包
bash packaging/macos/build.sh
# Windows PowerShell:
# pwsh packaging/windows/package.ps1

# 生成可部署的 Web 站点和 zip
bash packaging/web/build.sh
```

推送 `v*` 标签会触发 `.github/workflows/release.yml`，自动构建 macOS DMG、Windows setup / 便携 zip、Web zip，并把产物和 SHA-256 上传到 GitHub Release。

## 技术实现

- `nsh-core = 0.6.1`、`nsh-base = 0.6.1`、`nsh-platform-gpui = 0.6.1`
- `gpui-kit = 0.10.0`、`gpui-webview = 0.10.0`
- Rust 2024 edition，原生窗口和标题栏由 GPUI Kit 绘制
- 标题栏中的 `NSH 0.6.1 · Rust` 是真实的 nsh Rust 组件，由 `nsh-platform-gpui` 挂载
- 预览器是普通 JavaScript + 官方 Spine 4.3 WebGL runtime，没有任何 `.tsx` / React 代码
- 桌面端启动仅监听 `127.0.0.1` 的随机端口，所有本地文件请求都要求随机 token，并且只能访问用户刚选择的工程根目录

nsh 0.6.1 的 `nsh package` 面向 AppKit/Win32/Web 等 nsh host；本项目是 GPUI Kit 原生 host，因此使用仓库内的打包脚本生成 `.app` / `.dmg` 和 Windows zip，nsh runtime crates 仍直接编译进最终程序。

## 已验证

- 素材：`spine动画.zip` 中的“翻车鱼_儿童体”
- 素材：`spine动画.zip` 中的“座头鲸_儿童体”，3 个动作、2 套皮肤及 4.2 旧式 IK / transform 约束均通过
- 扫描出 119 个可加载文件，识别 3 个动作：`idle`、`move`、`move_side`
- 识别 2 套皮肤：`shuiyipi`、`yuanpi`
- 桌面本地桥接、动作切换、两套皮肤换装、默认皮肤初始化均通过
- 桌面拖入单个 `.spine` 文件时，父目录自动扫描和动作/皮肤识别通过
- Web 静态站点在 `/spinelab/` 子目录下通过，文件夹选择和 `.spine` 单文件提示均通过
- macOS `.app`、`.dmg` 已实际启动并截图验证，DMG 挂载和 ad-hoc 签名校验通过
- Windows 目标 `cargo check --target x86_64-pc-windows-msvc --all-targets` 通过
- Windows x64 release 可执行文件已通过 `cargo-xwin` 交叉编译，产物为无控制台窗口的 GUI
- NSIS 中文安装向导、静默安装和静默卸载已完成验证；文件、快捷方式、卸载项和 `.spine` 打开命令均正确
- Rust 单元测试 3 项通过，`cargo check`、`cargo clippy -D warnings` 通过

## 限制

- Spine 3.8 或更老的导出文件可能需要对应旧版 runtime，当前版本优先支持 Spine 4.x。
- 浏览器不能绕过目录权限读取“单个 `.spine` 旁边的文件”，网页版必须选择文件夹。
- Windows 安装包已通过交叉编译和安装/卸载流程验证，但尚未在真实 Windows 10/11 上完成应用界面的最终冒烟测试。
- 桌面包是 ad-hoc / 未签名构建，适合内部演示和团队分发；正式商店分发前应配置 Apple Developer ID、公证和 Windows 代码签名证书。
