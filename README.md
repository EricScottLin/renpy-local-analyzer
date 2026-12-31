# 游戏素材浏览器

单文件网页。双击打开，把游戏文件夹拖进去，在浏览器里翻看游戏里的图片、视频、音频和文本；
Ren'Py 游戏还能解析出角色和台词。

## 下载

<https://github.com/EricScottLin/renpy-local-analyzer/releases/latest/download/game-asset-browser.html>

下载后双击，用 Chrome 或 Edge 打开，不需要安装任何东西。

## 用法

1. 打开页面，把游戏文件夹拖进去，或点「选择文件夹」
2. 选**包含 `game` 子目录**的那一层（比如 `JustBros-2.28-pc`）
3. 顶部三个页签：**文件 / 角色 / 剧情**

## 能做什么

- **文件**：列出 `game` 目录里的全部文件，`.rpa` 归档里的内容也会展开列出来
- 图片直接显示缩略图，点开看大图
- 视频、音频点开就能播放
- 文本文件直接显示内容
- 显示不了的文件会说明原因，不用一个个试

- **角色**：角色卡片，点进去看该角色的立绘、相关 CG 和全部台词
- **剧情**：按章节（label）排好的台词，可按角色筛选、按关键词搜索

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
