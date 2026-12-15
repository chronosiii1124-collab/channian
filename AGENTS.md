# 为当前用户本地安装馋念

仅在用户要求安装、更新或启动时执行对应步骤。保留用户已有文件、收藏、CLI 和授权。不要为本地安装推送代码、配置外网访问或注册系统登录项。

1. 确认当前是 local-install 分支或该分支的源码包，根目录包含 install.py、resolver_server.py、FoodVision.swift。若只有 main 演示版，另选空目录克隆文档中的分支。不要覆盖现有工作目录。
2. 先检查 Python 3.11+、Node.js 和 npm、Chrome、macOS 的 swiftc。缺少的系统依赖按用户授权和系统策略安装，先说明需要用户处理的系统弹窗。自动抽帧筛选需要 macOS 的 Apple Vision。其他系统应说明限制。
3. 完整安装运行 `python3 install.py --with-douyin`。只要求基础功能时运行 `python3 install.py`。已有 CLI 会复用，缺少时官方安装器会安装 CLI 和配套 Skill。若需人工排障，请先读官方安装指南、本机 douyin-open-cli 的 SKILL.md 和命令帮助。不要复制开发者的配置、浏览器资料或数据库。
4. 在项目根目录运行 `.venv/bin/python -m unittest -v test_local`。运行 `python3 start.py --douyin` 打开授权面板；如有内置浏览器，运行 `python3 start.py --douyin --no-open` 并打开其返回的本机 URL。Windows 使用对应的 Python 解释器路径。确认 /api/health 返回 channian-local，页面显示「连接抖音」，首次空库正常。不要把静态页面或仅有 Vite 预览当成成功。
5. 用户自行点击连接、扫码确认和决定是否读取收藏。不要把二维码、私人链接、登录态或密钥写入对话、日志、仓库或第三方服务。授权和实际同步需单独验证，不要根据模拟测试宣称账号已连接。
6. 告知用户本机地址、下次启动命令、数据目录、已验证范围和未满足的依赖。排障时先看端口与启动错误，避免删除或替换用户数据。
