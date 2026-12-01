# 丝路食肆存档服务

这是可打包部署的 CloudBase 存档服务，目前仅完成本机 HTTP 联调。正式游戏的 `cloud-config.js` 保持关闭，未部署真实云端，也未购买资源。

## 接口和存档保护

- `GET /account` 返回当前凭证经身份服务验证后的用户 ID。
- `GET /game-save` 返回完整快照；无档返回404。
- `PUT /game-save` 校验完整快照、客户端版本、请求编号及旧版本，在同一事务中更新进度并保留请求回执。
- `OPTIONS` 支持明确来源的跨域预检。未配置的浏览器来源被拒绝，凭证及响应禁止缓存。
- 同一请求编号与相同内容重试，返回首次成功结果；编号相同、内容不同返回422。并发版本不符返回409，保留双方进度。

每个账号的归属来自 CloudBase 身份服务验证，不接受客户端提交的归属 ID。当前快照集合及回执集合必须禁止客户端直接读写，只由服务端访问。回执中保留原完整响应，可用于历史恢复；正式运营需另行确定保留策略及外部备份。

## 本机检查

需要 Node.js 22及以上。

```sh
npm ci --ignore-scripts
npm test
npm run bundle
```

`dist` 为云函数候选目录，入口 `index.main`。打包会复制游戏使用的快照校验器，并锁定官方依赖 `@cloudbase/node-sdk` 4.2.1。`test` 下的本机模拟服务及虚构账号不会进入部署包。

## 部署前配置

以下变量只配置在云函数环境中：

| 变量 | 用途 |
| --- | --- |
| `SRI_CLOUDBASE_ENV` | 当前独立环境 ID |
| `SRI_CLOUD_MODE` | `pilot` 或 `production`，必须显式填写 |
| `SRI_PILOT_USER_IDS` | 试点允许的真实测试用户 ID，逗号分隔；`pilot` 模式不可为空 |
| `SRI_ALLOWED_ORIGINS` | 允许的精确来源，逗号分隔，例如安卓的 `https://localhost`；不接受 `*` |

准备 `sri_game_saves_v1` 与 `sri_save_operations_v1` 集合，两者均禁止直接客户端访问。PostgreSQL 环境需要启用兼容文档接口的 `pgdoc` 插件，传统文档环境可直接使用文档接口。部署前核对所选云函数运行时与依赖的 Node.js 要求。

HTTP 网关需映射 `/game-save` 及 `/account` 到函数，并核实实际收到的 `event.path` 与这两个路径一致。当前入口不会猜测或删除不明路径前缀。先验证白名单账号能读写、另一个账号不可越权、预检和并发行为，再填写游戏公开配置中的环境及 HTTPS 地址。

真实云端验收未完成前，不开启正式配置，不把本机模拟通过计为线上通过。密钥、凭证、私有配置和生成目录均不纳入 Git。

官方接口依据：[当前用户信息](https://docs.cloudbase.net/http-api/auth/user-me)、[用户名登录](https://docs.cloudbase.net/http-api/auth/auth-sign-in)、[令牌刷新](https://docs.cloudbase.net/http-api/auth/auth-grant-token)、[pgdoc 使用说明](https://docs.cloudbase.net/database/postgresql/pg-doc-usage)。
