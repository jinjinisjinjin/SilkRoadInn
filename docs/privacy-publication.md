# 公开隐私页

发布目标：<https://jinjinisjinjin.github.io/SilkRoadInn/privacy/>

公开页面和应用内的隐私说明共用 `game/playable-v0.1/privacy.html` 与 `data/release.json`。公开版本将版本号、日期、开发者名称和邮箱直接写入 HTML，关闭 JavaScript 后也能完整阅读。应用内保留随安装包提供的说明，离线仍可打开。

## 更新与发布

1. 核对政策符合该版本实际行为，再更新上述两份源文件。
2. 在仓库根目录运行 `node tools/publishing/build-privacy-site.mjs`。
3. 检查 `output/privacy-site/privacy/index.html`，确认无需登录、无脚本和游戏资源依赖、邮箱可读且手机宽度没有横向溢出。
4. 仅将生成目录的四个文件提交到独立 `gh-pages` 分支。GitHub Pages 的发布源设为该分支的根目录。
5. 等待 Pages 构建完成，以未登录浏览器访问公开地址，检查 HTTPS、正文、日期和联系邮箱，再将地址用于商店资料。

公开分支只包含隐私页、两个入口跳转页和 `.nojekyll`。不要发布安装包、上传签名、玩家存档、测试截图、反馈邮件或整个游戏目录。当前未启用云存档、账号、广告、支付和统计；这些功能正式启用前必须同步更新政策。

当前页面为中文内测说明。商店上线前仍需核对发布版本的功能、商店数据安全表和面向地区所需语言；公开页面本身不代表游戏已上架。
