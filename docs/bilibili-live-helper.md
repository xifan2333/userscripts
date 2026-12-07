# B站推流码获取工具使用说明

## 功能

- 获取 **RTMP / SRT** 推流地址与推流码，可直接填进 OBS 等推流软件
- 需要时自动走人脸验证（扫码轮询，验证通过后自动重试开播）
- 直播中修改直播标题、直播分区，无需重新开播
- 按登录账号自动获取房间号，显示房间状态（未开播 / 直播中 / 轮播）与当前人气
- 「观众弹幕」标签页：显示直播间在线人数与在线观众列表，并实时接收弹幕、礼物；点击某条弹幕可回复（@ 对方），不选对象时为普通发弹幕
- 导出当前浏览器里 bilibili.com 的全部 Cookie（含 HttpOnly 的 SESSDATA，供弹幕转发等工具使用），可获取、可复制
- 调试日志统一输出到浏览器控制台（F12，过滤 `BiliLive`）：每个请求的请求头、请求体、响应体都会记录，推流码、Cookie、csrf、实名信息已脱敏
- 像素风界面（pixelcn + Pixelarticons + Fusion Pixel 字体），支持亮色 / 暗色模式，面板可拖动

## 使用步骤

1. 安装脚本（[脚本猫](https://docs.scriptcat.org/) 或 Tampermonkey）
2. 打开任意 `bilibili.com` 页面，右下角点击粉色像素按钮打开面板
3. 填写房间 ID，或点击「自动获取」按当前登录账号获取
4. 选择直播分区、填写直播标题
5. 点击「获取推流并开播」；若平台要求人脸验证，会弹出二维码（附轮询倒计时），用 B 站客户端扫码即可
6. 复制「服务器地址」与「推流码」填入 OBS；若返回了 SRT 协议，可点 RTMP/SRT 标签切换
7. 直播期间可点「更新标题 / 更新分区」；结束后点「结束直播」
8. 「观众弹幕」标签页：自动刷新在线观众（每 30 秒）；点「连接弹幕」接收实时弹幕，点击某条弹幕后输入文字并回车或点「发送」即可回复，点「断开」结束连接
9. 「账号凭证」标签页点「获取」读取浏览器里的 Cookie，点「复制」复制整串
10. 遇到问题时打开浏览器控制台（F12），勾选 Preserve log，过滤 `BiliLive`，复制日志反馈。需要看完整内容时，把脚本顶部的 `LOG_REDACT` 改成 `false`，此时日志里会出现 Cookie 和推流码，发给别人之前请先涂掉

## 实现说明

- 开播请求使用**直播姬 APP 签名**（`appkey` + `sign`，参数与 [bili-live-hime](https://github.com/Rsplwe/bili-live-hime) 一致），可绕过部分账号的人脸识别门槛
- 直播姬版本号（`version` / `build`）从直播姬版本接口动态获取并缓存 6 小时，取不到时回退到内置版本
- 分区列表缓存 1 天，避免每次打开面板都请求
- 推流码每次开播可能变化，获取后会提示是否与上一次一致
- 界面基于 [pixelcn](https://pixelcn.vercel.app)（nintendo 主题），整个面板挂在 Shadow DOM（`#bili-live-helper-host`）内，样式不污染 bilibili.com 也不被页面样式影响；图标为 Pixelarticons 内联 SVG；字体为 Fusion Pixel 12px
- 开播需要人脸验证时分两种：返回码 60024 使用响应里的 `data.qr` 生成二维码，轮询 `IsUserIdentifiedByFaceAuth`（`face_auth_code=60024`）；返回码 60043 走 V2 流程：用 `risk_extra.v_voucher` 请求 `x/gaia-vgate/v2/register`，解密响应得到验证类型与 token，类型为 `realname` 时生成 `h5/risk-control/realname` 二维码，并轮询 `x/gaia-vgate/v2/validatePreCheck`（`status == 1` 为通过），通过后自动重新开播一次；其他验证类型会提示暂不支持。V2 流程参考 [Radekyspec/StartLive](https://github.com/Radekyspec/StartLive)
- 结束直播前会弹出面板内的确认窗口（点空白处、按 Esc 均视为取消）
- 在线观众使用 `getOnlineGoldRank`（无需登录、无需签名）：`onlineNum` 为在线人数，列表按每页 50 条翻页；该接口最多返回约 450 人（实测第 9 页后为空），大房间看到的是榜单前列，不是全部观众。接口失败时回退到 `queryContributionRank`（WBI 签名，`count` 为在线人数）
- 「人气」取自房间信息的 `online`，与在线人数不是同一个数
- 实时弹幕通过 WebSocket 连接弹幕服务器（`getDanmuInfo` 取 token，WBI 签名），使用 zlib 压缩（protover 2），只保留最近 200 条；服务器若返回 brotli 数据会在列表中提示不支持
- 发送与回复弹幕使用 `POST /msg/send`，回复时带上对方 UID（`reply_mid`）与弹幕 ID（`replay_dmid`），取不到弹幕 ID 时只 @ 对方；发送过快、超长等错误会在面板中显示
- 长时间无信号时平台会自动关闭直播，属正常行为

## 常见问题

| 现象 | 处理方式 |
| --- | --- |
| 提示无法获取 CSRF 令牌 | 确认已在 `bilibili.com` 登录后再打开面板 |
| 设置标题失败 | 确认当前账号对该直播间有权限（主播本人） |
| 人脸验证超时 | 重新点击「获取推流并开播」，重新扫码 |
| 分区列表加载失败 | 面板上会提示，点击文字重试 |
| 扫码后无反应或提示验证次数上限 | 在控制台过滤 `BiliLive` 复制日志反馈；据官方回复每天约 10 次，0 点重置，达到上限请隔天再试 |
| 在线观众只有几百人 | 接口最多返回约 450 人，属平台限制；标题里的「在线观众 N」是真实在线人数 |
| 弹幕连接失败 | 确认房间 ID 正确且已登录；在控制台过滤 `BiliLive`，查看 getDanmuInfo 请求的响应体 |
| 发送弹幕失败 | 面板会显示错误码：`10031` 发送过快，`1003212` 超出长度，`-111` CSRF 校验失败（重新登录） |

## 参考项目

- [Rsplwe/bili-live-hime](https://github.com/Rsplwe/bili-live-hime)：签名算法与接口参数
- [bilibili-API-collect 文档镜像](https://sessionhu.github.io/bilibili-API-collect/)：接口字段说明（原仓库已停止维护并下架，这里引用的是镜像）
- [qydysky/bili_danmu](https://github.com/qydysky/bili_danmu)：在线观众接口与弹幕协议参考
- [Dinkie Icons](https://github.com/atelier-anchor/dinkie-icons)（MIT）：浮动按钮上的 B 站像素图标
