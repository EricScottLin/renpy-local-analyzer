# Ren'Py 本地素材与角色分析器

一个**单文件网页**：双击打开，把游戏文件夹拖进去，在本机浏览器里解析出
角色、立绘、CG、视频和剧情台词。不联网、不上传、不需要安装任何东西。

成品：`dist/RenPy本地素材分析器.html`（约 50 KB，单文件，含全部代码）。

## 下载

- 直接下：<https://github.com/EricScottLin/renpy-local-analyzer/releases/download/v1.0.0/renpy-local-analyzer.html>
- 或者仓库里的 `dist/RenPy本地素材分析器.html`（同一个文件）

下载后双击，用 Chrome / Edge 打开，不需要安装任何东西。

## 用法

1. 双击 HTML 文件，用 Chrome / Edge 打开
2. 把游戏文件夹（含 `game/` 的那一层）拖进页面，或点「选择文件夹」
3. 等进度条走完，用顶部的 **总览 / 角色 / 素材 / 剧情** 四个标签查看

支持直接拖单个 `.rpa`，或拖只含散装图片的目录（pygame、Godot 导出的裸素材都行）。

## 它能分析出什么

| 能力 | 依据 |
|---|---|
| 解 `.rpa` | 按 Ren'Py 官方 RPA-2.0 / RPA-3.x 格式，在浏览器里用 `DecompressionStream` 解压索引，图片按需读取 |
| 认角色 | `.rpy` / `.rpyc` 里的 `define e = Character("名字", image="eileen")` |
| 台词归属 | AST 里 `Say` 节点的 `who` 字段 → 变量名 → 角色 |
| 立绘 / 表情 / CG | 图片文件名前缀（image tag）+ 脚本里 `scene` / `show` 的当前画面状态 |
| 剧情分段 | `Label` 节点，按出现顺序排列 |
| 视频 | `.webm` / `.mp4` / `.ogv` 等，点开在页面里直接播放 |

`.rpyc` 是 Python pickle 序列化的 AST，浏览器里没有 Python，所以内置了一个
**pickle 虚拟机**（支持协议 0–4 的常用操作码），把 AST 还原成普通对象后再遍历。
只允许基础类型，遇到可执行对象直接拒绝。

## 界面

- **总览**：角色数、图片数、视频数、台词数，出场最多的角色，归档解析情况与告警
- **角色**：角色卡片（首张立绘当封面）→ 点进去看该角色全部图片、相关 CG、全部台词
- **素材**：角色立绘 / 背景 / 事件CG / 界面 / 视频 / 其他，点图放大
- **剧情**：按 label 分段的台词流，可按角色筛选、按关键词搜索

## 已知边界

- 只有 `.rpyc`、且不是标准 Ren'Py 编译产物的游戏（魔改、加密、二次打包），可能解析不出台词；
  角色分组和素材浏览不受影响，会退化成按文件名前缀分组。
- 图片是**按需读取**的，不占内存；但一次性渲染上千张缩略图仍会卡，列表里做了「显示更多」分批。
- 浏览器需要支持 `DecompressionStream`：Chrome 80+ / Edge 88+ / Firefox 113+ / Safari 16.4+。
- 单文件大小上限受浏览器内存限制，几个 GB 的游戏建议只拖 `game/` 目录。

## 隐私

页面没有任何 `fetch` / `XMLHttpRequest` 网络请求，断网可完整运行。
文件只在内存里读，不写入磁盘（除了你自己另存）。

## 目录结构

```
src/core.js        Pickle 虚拟机、RPA 读取、AST 遍历
src/pipeline.js    文件分类、角色归并、分组、统计（不含 DOM，可单独测试）
src/app.js         界面渲染与交互
src/index.html     页面模板与样式
build.py           把三个 js 内联进 html，产出 dist 单文件
test/              node 单元测试（pickle / rpa / pipeline）与浏览器端到端测试
```

重新构建：`python3 build.py`

测试：

```bash
cd test && node test_core.js && node test_pipeline.js   # pickle / rpa / 数据管线
npm i jsdom && JSDOM_PATH=$(pwd)/node_modules/jsdom node test/dom_test.js   # 页面渲染冒烟测试
python3 test/browser_test.py      # 真实浏览器端到端，需要 playwright + chromium
```

## 与已有项目的区别

| 项目 | 形态 | 说明 |
|---|---|---|
| [DinakiS/renpy-resources-viewer](https://github.com/DinakiS/renpy-resources-viewer) | Python 桌面程序 | 2018 年后未更新，需装 Python |
| [mortael/renpy-toolkit](https://github.com/mortael/renpy-toolkit) | 浏览器端工具 | 2026 年仍在维护，功能面更广 |
| 本项目 | 单文件网页 | 零依赖、双击即用；重点在「按角色聚合」——角色页直接给出该角色的立绘、相关 CG 和全部台词 |

三者的实现互不派生。本项目从 Ren'Py 官方 `renpy/loader.py`、`renpy/ast.py`
的公开格式规范出发独立实现，代码为 MIT 许可。

## 边界

只用于处理你自己拥有的游戏副本，导出的素材不要再分发。
