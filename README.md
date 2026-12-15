# 馋念 · 本地完整版

把抖音收藏里的探店视频放到城市地图上，把做饭视频留在「在家做」。首次安装从空收藏开始，使用者用自己的抖音账号扫码。无需部署网站或注册馋念账号。

## 把这句话发给 Codex 或能执行本机命令的 AI 助手

> 请在我的电脑上安装馋念本地完整版。仓库 https://github.com/chronosiii1124-collab/channian.git ，请明确克隆 local-install 分支，按 AGENTS.md 和 README.md 检查依赖，安装完整版及所需的官方抖音 CLI 与 Skill，启动后打开抖音连接页。我会自己扫码和决定何时同步。保留已有数据，不要上传、发布或配置开机启动。

[本地版分支](https://github.com/chronosiii1124-collab/channian/tree/local-install)包含前端、Python 服务、SQLite 存储、Apple Vision 源码和安装脚本。默认 main 分支仍是[静态演示](https://chronosiii1124-collab.github.io/channian/)，只有公开样例。

## 自己安装

完整功能推荐 macOS。准备 Git、Python 3.11+、Node.js 22.12+（推荐 24，含 npm）、Google Chrome 和 Xcode 命令行工具（含 swiftc）。Mac 缺少编译工具时运行 `xcode-select --install` 并完成系统安装。安装器不要求管理员密码。其他系统可以尝试手动录入、浏览地图等基础功能，Apple Vision 自动筛选仅支持 macOS。

```sh
git clone --branch local-install --single-branch https://github.com/chronosiii1124-collab/channian.git channian-local
cd channian-local
python3 install.py --with-douyin
python3 start.py --douyin
```

- 安装器在项目内创建 .venv，安装锁定的前端依赖、构建网页，并在 Mac 上编译食物识别程序。已有的抖音 CLI 会被复用。缺少时从[官方安装指南](https://lf-aihub.douyinpic.com/obj/developer/douyin-open-cli/douyin-open-cli-installation-guide.md)指定的 HTTPS 渠道下载安装器，由它安装 CLI 和配套 Skill。无需向馋念提供模型账号。只装基础版可以省去 `--with-douyin`。
- 启动后打开[本机连接页](http://127.0.0.1:18775/?page=saved&connect=douyin)。点击「连接抖音」，用手机抖音扫码并确认，然后点击「我已扫码确认」。已有有效授权时会直接复用。点击「一键同步新收藏」才会读取收藏。也可从「收藏 → 加念想 → 抖音收藏」进入。
- 同步先查看最近最多 5 页，逐条去重。文字不明确时抽取视频画面，证据不足或无法播放时留给你确认。请保持面板打开直到结束，待确认列表仅保留在当前面板。更早的收藏可继续翻页。中断后重新同步，已入库作品会跳过。新收藏排在最上方，打开详情再退出后清除红点。
- 收藏访问取决于抖音账号、实际授权和接口可用性。请阅读[抖音 CLI 使用说明](https://lf3-cdn-tos.draftstatic.com/obj/ies-hotsoon-draft/microapp/86028a46-aa98-44d8-96eb-7b6add11cbe9.html)。没有权限时可以粘贴链接或手工补录。项目不含他人的登录凭据，也不读取聊天记录。

## 使用与维护

- 下次运行 `python3 start.py`，Mac 也可双击「启动馋念.command」。启动器会复用已运行的服务。重启电脑后需重新启动。只在本机 127.0.0.1 上监听，默认端口 18775。界面加载失败时先重新启动并刷新，勿删除数据库。
- 运行 `python3 start.py --no-open` 可只查看或启动服务，输出进程号和本地地址。Mac 上可在活动监视器核对并退出该服务进程。首次启动也可以运行 `python3 start.py --foreground` 在终端查看错误，用 Ctrl+C 停止。启动失败时先检查端口是否被占用。
- 收藏库默认位于用户主目录的 `.channian/channian.db`。停止服务后备份数据库及同名 -wal、-shm 文件（如有）。切换账号不会自动隔离数据。不同使用者请使用不同的操作系统账号。更换本机数据目录时请同时切换端口，以隔离浏览器缓存。
- 可选环境变量为 `CHANNIAN_PORT`、`CHANNIAN_DATA_DIR`、`CHANNIAN_CLI` 和 `CHANNIAN_CHROME`。后两项填写可执行文件的完整路径。更改后需重启后台。更新时先停止后台并备份，再在该分支运行 `git pull --ff-only` 和安装命令。不要覆盖自己修改过的文件。
- 项目自测可在 Mac 上运行 `.venv/bin/python -m unittest -v test_local`。使用临时数据库与模拟授权，不会读取你的账号。

## 数据边界

收藏保存在本机 SQLite，浏览器保存偏好和部分缓存。抖音 CLI 自行管理登录态。二维码和授权信息请只在自己的设备上查看。访问抖音、加载封面、解析链接需要联网。扫码权限以手机授权页为准，可在抖音的授权管理中撤销。

高德、DeepSeek 和视觉模型可选。直接点高德网页搜索无需密钥。配置高德 MCP 后会发送店名、城市等搜索信息，密钥保存在本机数据目录的 amap-mcp-key 文件中。配置分类或视觉模型后，标题、文案或抽取的图片等可能发往所选服务并产生费用。网页中填写的模型密钥仅留在服务进程中。不要提交私人数据目录、密钥、二维码、授权信息或导出的收藏。

![城市地图演示](docs/screenshots/map.jpg)
