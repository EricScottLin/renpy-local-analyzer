# 游戏素材浏览器

单文件网页。双击打开，把游戏文件夹拖进去，在浏览器里翻看游戏里的图片、视频、音频和文本；
Ren'Py 游戏还能解析出角色和台词。

## 下载

<https://github.com/EricScottLin/renpy-local-analyzer/releases/latest/download/game-asset-browser.html>

下载后双击，用 Chrome 或 Edge 打开，不需要安装任何东西。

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
