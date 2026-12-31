# 游戏素材浏览器

单文件网页。双击打开，把游戏文件夹拖进去，在浏览器里翻看游戏里的图片、视频、音频和文本；
Ren'Py 游戏还能解析出角色和台词。

## 下载

| 版本 | 说明 | 链接 |
|---|---|---|
| 正式版 | 日常用 | <https://github.com/EricScottLin/renpy-local-analyzer/releases/latest/download/game-asset-browser.html> |
| 开发版 | 多了「开发信息」和清单导出，用来反馈问题 | <https://github.com/EricScottLin/renpy-local-analyzer/releases/download/v1.3.0-dev/game-asset-browser-dev.html> |

两个版本功能一致，开发版额外提供：识别不了的扩展名统计、Unity 检测结果、解析错误列表，
以及一键复制 / 导出文件清单。

## 用法

1. 打开页面，把游戏文件夹拖进去，或点「选择文件夹」
2. 选**包含 `game` 子目录**的那一层（比如 `JustBros-2.28-pc`）
3. 左侧是文件列表，右侧是预览；顶部两个页签：**浏览 / 剧情**

### 多标签

- 已经载入一个游戏后，**再拖一个文件夹进来会新开一个标签页**，不会替换掉当前的
- 顶部标签之间点击切换，每个标签各自保留自己的角色、筛选、选中位置和滚动位置
- 标签上的 `✕` 关闭；`＋ 加游戏` 再开一个
- 多个游戏可以同时开着来回对照

### 浏览页

左边按角色列出该角色的素材，右边大图预览。

| 按键 | 作用 |
|---|---|
| ↑ ↓ | 上一个 / 下一个文件 |
| ← → | 上一个 / 下一个角色（「全部文件」模式下切换类型） |
| PageUp / PageDown | 跳 8 个 |
| Home / End | 第一个 / 最后一个 |
| D | 下载当前文件 |

- 点右侧预览上方的「下载」，文件会存到浏览器默认下载目录
- 图片直接显示，视频/音频可以播放，文本直接显示内容
- 显示不了的文件会说明原因

## Unity 游戏

能做的：

- 列出 `*_Data` 目录里的文件（`resources.assets`、`sharedassets*.assets`、`Managed/*.dll` 等）
- `StreamingAssets` 里的图片、音频、视频可以直接预览
- 读出 Unity 版本（解析 `.assets` 的 UnityFS 头）
- 点开 `.assets` / `.bundle` 会说明它是什么包、什么引擎版本

暂时不能做的：把 `.assets` 里的贴图、模型解出来。完整支持需要

1. UnityFS 块解压（LZ4 可行，LZMA 浏览器没有现成解码器）
2. SerializedFile 结构解析（对象表、类型树、字符串表）
3. Texture2D 解码（ASTC / ETC2 / DXT / BC7 → PNG）

这是 AssetStudio / AssetRipper 那个量级的工程，所以现在这类文件只做识别和定位，
导出请用 [AssetRipper](https://github.com/AssetRipper/AssetRipper)。

## 导出清单

列表每行右边有个 ⚑，点一下标记“这个文件有问题”，导出时会带上标记。

- **复制列表**：把文件清单复制到剪贴板，格式是 `类型 <TAB> 大小 <TAB> 路径 <TAB> 来源 <TAB> 标记`
- **导出清单**：下载 JSON，内容包含完整文件列表、无法识别的扩展名统计、Unity 检测结果、
  归档解析结果、脚本解析错误、标记文件，以及生成时间与浏览器信息

反馈问题时把 JSON 或复制的清单发过来即可，不用再跑命令。

## 支持格式

| 类型 | 格式 |
|---|---|
| 归档 | Ren'Py `.rpa`（RPA-2.0 / RPA-3.x） |
| 脚本 | `.rpyc` / `.rpymc`（RENPY RPC2）、`.rpy` / `.rpym` 源码 |
| 图片 | png / jpg / jpeg / webp / gif / bmp / avif / svg |
| 视频 | mp4 / webm / ogv / mov |
| 音频 | mp3 / ogg / wav / flac / m4a |
| 文本 | txt / json / rpy / csv / xml / html / js / md / log 等 |

`lib/`、`renpy/` 这些引擎目录会自动跳过，不会被列进文件列表。

## 说明

- 视频和动图：游戏里有 `.webm` / `.mp4` 之类才会出现在「视频」里；`.gif` / `.webp` 动图算图片，会在预览里动
- 页面没有任何网络请求，断网也能用；文件只在内存里读
- 只用于处理你自己拥有的游戏副本，导出的素材不要再分发

## 开发

```
src/core.js       Pickle 虚拟机、RPA 读取、RPYC 容器解析、AST 遍历
src/inventory.js  文件分类、归档展开、预览、角色与台词归并
src/app.js        界面
src/index.html    模板与样式
build.py          内联成单文件，产物在 dist/
```

构建与测试：

```bash
python3 build.py
cd test && node test_core.js && node test_inventory.js
JSDOM_PATH=$(pwd)/node_modules/jsdom node test/dom_test.js
```
