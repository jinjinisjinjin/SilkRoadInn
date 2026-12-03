# 公开隐私页

发布目标：<https://jinjinisjinjin.github.io/SilkRoadInn/privacy/>

公开页面和应用内的隐私说明共用 `game/playable-v0.1/privacy.html` 与 `data/release.json`。公开版本将版本号、日期、开发者名称和邮箱直接写入 HTML，关闭 JavaScript 后也能完整阅读。应用内保留随安装包提供的说明，离线仍可打开。

## 更新与发布

1. 核对政策符合该版本实际行为，再更新上述两份源文件。
2. 在仓库根目录运行 `node tools/publishing/build-privacy-site.mjs`。
3. 检查 `output/privacy-site/privacy/index.html`，确认无需登录、无脚本和游戏资源依赖、邮箱可读且手机宽度没有横向溢出。
4. 仅将生成目录内容提交到独立 `gh-pages` 分支，包括隐私页、入口跳转、`.nojekyll`、账号删除网页及其必要脚本。GitHub Pages 的发布源设为该分支的根目录。
5. 等待 Pages 构建完成，以未登录浏览器访问公开地址，检查 HTTPS、正文、日期和联系邮箱，再将地址用于商店资料。

账号删除地址为 `https://jinjinisjinjin.github.io/SilkRoadInn/account-deletion/`。该网页仅使用公开项目配置，没有管理员权限；需要联网和脚本。隐私页本身无需脚本。

不要发布安装包、上传签名、玩家存档、测试截图、反馈邮件或整个游戏目录。0.1.26 政策覆盖可选 Firebase 账号、云存档及删除流程，披露香港数据库与最小安全记录留存；广告、支付和统计尚未接入。政策、服务权限与实际对外安装包需同步启用。

当前页面为中文内测说明。商店上线前仍需核对发布版本的功能、商店数据安全表和面向地区所需语言；公开页面本身不代表游戏已上架。
