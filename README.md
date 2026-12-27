# 馋念 · 本地完整版

把抖音收藏里的探店视频放到城市地图上，把做饭视频留在「在家做」。首次安装时收藏为空，可以扫码导入自己的抖音收藏，也可以直接粘贴聊天分享。无需部署网站或注册馋念账号。

[![点击播放馋念使用演示，26 秒](docs/screenshots/video-cover.jpg)](https://chronosiii1124-collab.github.io/channian/watch/)

[在线体验地图](https://chronosiii1124-collab.github.io/channian/) · [下载最新本地版源码 ZIP](https://github.com/chronosiii1124-collab/channian/archive/refs/heads/local-install.zip)

**本次新增**　可以把聊天里收到的抖音、小红书链接粘贴进来，单独导入或和抖音收藏一起导入。两种来源可分别设置数量，预览后勾选要保存的内容。相同抖音作品 ID 会自动合并，之后可以按来源查找。首次使用时，点「导入我的收藏」即可开始。点 × 关闭提示后，同一浏览器会记住选择，之后仍可从「收藏 → 加念想」导入。

下面是我收藏的部分探店视频和菜谱。安装本地版后，你的收藏页只显示自己导入的内容。

![我的馋念收藏，按城市、来源和菜谱浏览](docs/screenshots/collection.jpg)

## 把这句话发给 Codex 或能执行本机命令的 AI 助手

> 请在我的电脑上安装馋念本地完整版。仓库 https://github.com/chronosiii1124-collab/channian.git ，请明确克隆 local-install 分支，按 AGENTS.md 和 README.md 检查依赖，安装完整版及所需的官方抖音 CLI 与 Skill，启动后打开抖音连接页。我会自己扫码和决定何时同步。保留已有数据，不要上传、发布或配置开机启动。

[本地版分支](https://github.com/chronosiii1124-collab/channian/tree/local-install)包含前端、Python 服务、SQLite 存储、Apple Vision 源码和安装脚本。[静态演示](https://chronosiii1124-collab.github.io/channian/)使用 30 条公开样例，覆盖 20 个城市。样例保留在仓库源码中供演示构建使用，本机应用的构建产物不包含样例收藏和示例菜谱。首次使用新数据库时收藏为零，重复安装会保留已有数据。

## 自己安装

完整功能推荐 macOS。准备 Git、Python 3.11+、Node.js 22.12+（推荐 24，含 npm）、Google Chrome 和 Xcode 命令行工具（含 swiftc）。Mac 缺少编译工具时运行 `xcode-select --install` 并完成系统安装。安装器不要求管理员密码。其他系统可以尝试手动录入、浏览地图等基础功能，Apple Vision 自动筛选仅支持 macOS。

```sh
git clone --branch local-install --single-branch https://github.com/chronosiii1124-collab/channian.git channian-local
cd channian-local
python3 install.py --with-douyin
python3 start.py --douyin
```

- 安装器在项目内创建 .venv，安装锁定的前端依赖、构建网页，并在 Mac 上编译食物识别程序。已有的抖音 CLI 会被复用。缺少时从[官方安装指南](https://lf-aihub.douyinpic.com/obj/developer/douyin-open-cli/douyin-open-cli-installation-guide.md)指定的 HTTPS 渠道下载安装器，由它安装 CLI 和配套 Skill。无需向馋念提供模型账号。只装基础版可以省去 `--with-douyin`。

## 选择要收录的内容

打开[本机导入页](http://127.0.0.1:18775/?page=saved&connect=douyin)，或从「收藏 → 加念想 → 收藏与聊天」进入。两个来源可单选或一起选，各自可选 10 条、30 条、100 条、自定义正整数或全部。

- **抖音收藏**默认读取最近 30 条。请先阅读[抖音 CLI 使用说明](https://lf3-cdn-tos.draftstatic.com/obj/ies-hotsoon-draft/microapp/86028a46-aa98-44d8-96eb-7b6add11cbe9.html)。首次点击「连接抖音」，用自己的手机扫码授权，再点「我已扫码确认」。已有有效授权可以直接预览。点击「预览导入内容」才会读取收藏。「全部」逐页读取当前账号和接口能返回的收藏。已有作品也占读取名额。
- **全部收录**保存所选范围内的作品，标记为待分类。**只收美食**会对抖音收藏检查封面和画面，文字不明确时抽帧，证据不足或无法播放的作品留在面板中供手动补录。该模式也可选择「增量同步新收藏」，从最新一条开始检查至上次同步位置，最多 5 页。选择「全部」时无需勾选增量同步。
- **聊天分享**默认关闭。当前抖音 CLI 不提供私信历史读取命令。可以只选聊天，在本机粘贴内容或导入 UTF-8 的 .txt、.md 文件，无需扫码。默认只识别抖音和小红书的分享链接，每个链接算一条，默认从开头取 10 条，也可从末尾取。勾选纯文字后，另收录无链接的文字行，每行最多 500 字。原始聊天文本在浏览器内解析，确认后只保存选中的条目。请先检查预览，移除不想保留的内容。
- **确认导入**后才写入本机收藏。相同抖音作品 ID 会合并来源。短链接不联网展开，只按同一短链去重。已删除的作品不会恢复。点击「查看收藏」可按来源筛选，合并的作品在两个来源里均可见，总数只算一次。新收藏排在最上方，打开详情再退出后清除红点。
- 点击「停止」将结束后续处理，已经写入的内容会保留。面板关闭后待确认列表会消失，需补录时请先在面板中操作。

## 使用与维护

- 下次运行 `python3 start.py`，Mac 也可双击「启动馋念.command」。启动器会复用已运行的服务。重启电脑后需重新启动。只在本机 127.0.0.1 上监听，默认端口 18775。界面加载失败时先重新启动并刷新，勿删除数据库。
- 运行 `python3 start.py --no-open` 可只查看或启动服务，输出进程号和本地地址。Mac 上可在活动监视器核对并退出该服务进程。首次启动也可以运行 `python3 start.py --foreground` 在终端查看错误，用 Ctrl+C 停止。启动失败时先检查端口是否被占用。
- 收藏库默认位于用户主目录的 `.channian/channian.db`。停止服务后备份数据库及同名 -wal、-shm 文件（如有）。切换账号不会自动隔离数据。不同使用者请使用不同的操作系统账号。更换本机数据目录时请同时切换端口，以隔离浏览器缓存。
- 可选环境变量为 `CHANNIAN_PORT`、`CHANNIAN_DATA_DIR`、`CHANNIAN_CLI` 和 `CHANNIAN_CHROME`。后两项填写可执行文件的完整路径。更改后需重启后台。更新时先停止后台并备份，再在该分支运行 `git pull --ff-only` 和安装命令。不要覆盖自己修改过的文件。
- 可选运行 `npm run build:public` 生成独立的演示版目录 dist-public，以便同时核验演示版与本机版的数据边界。在 Mac 上运行 `.venv/bin/python -m unittest -v test_local test_import` 和 `node --test test_import.mjs`。测试使用临时数据库与模拟授权，不会读取你的账号。

## 数据边界

收藏保存在本机 SQLite，浏览器保存偏好和部分缓存。抖音 CLI 自行管理登录态。二维码和授权信息请只在自己的设备上查看。访问抖音、加载封面、解析链接需要联网。扫码权限以手机授权页为准，可在抖音的授权管理中撤销。

高德、DeepSeek 和视觉模型可选。直接点高德网页搜索无需密钥。配置高德 MCP 后会发送店名、城市等搜索信息，密钥保存在本机数据目录的 amap-mcp-key 文件中。配置分类或视觉模型后，标题、文案或抽取的图片等可能发往所选服务并产生费用。网页中填写的模型密钥仅留在服务进程中。不要提交私人数据目录、密钥、二维码、授权信息或导出的收藏。

![城市地图演示](docs/screenshots/map.jpg)
