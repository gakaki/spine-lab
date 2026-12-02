Spine Lab for Windows
=====================

安装版（推荐）
--------------
1. 双击 SpineLab-*-windows-x64-setup.exe。
2. 按安装向导完成安装。
3. 从开始菜单或桌面快捷方式启动 Spine Lab。
4. 将 .spine 文件或整个工程文件夹拖到窗口上方虚线区域。
5. 也可以点击“文件夹”或“.spine”按钮选择素材。

安装程序会创建开始菜单和桌面快捷方式，并在系统允许时关联 .spine 工程文件。
卸载入口在“设置 > 应用 > 已安装的应用”或开始菜单的“卸载 Spine Lab”。

便携版
------
也可以解压 ZIP 后直接双击 spine-lab.exe，不需要安装。

系统要求
--------
- Windows 10 1809 或更新版本，推荐 Windows 11。
- Microsoft Visual C++ 2015-2022 x64 运行库。安装版会在缺失时自动安装；
  便携版可运行同目录的 VC_redist.x64.exe。
- Microsoft Edge WebView2 Runtime。Windows 10/11 通常已经安装；
  安装版会在缺失时尝试自动安装；如果窗口内容仍为空白，请从 Microsoft
  官网安装 Evergreen WebView2 Runtime。

说明
----
- .spine 是 Spine 编辑器工程文件。播放动画还需要同目录导出的
  .json 或 .skel、.atlas.txt 以及纹理图片。
- 安装包和程序未使用商业代码签名证书。首次运行若出现 SmartScreen
  提示，请核对文件来源和 SHA-256 后再选择“仍要运行”。
