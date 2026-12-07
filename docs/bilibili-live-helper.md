# B站推流码获取工具使用说明

## 功能

- 获取 **RTMP / SRT** 推流地址与推流码，可直接填进 OBS 等推流软件
- 需要时自动走人脸验证（扫码轮询，验证通过后自动重试开播）
- 直播中修改直播标题、直播分区，无需重新开播
- 按登录账号自动获取房间号，显示房间状态（未开播 / 直播中 / 轮播）与当前人气
- 导出 Cookies（供弹幕转发等工具使用），默认遮罩显示，可显隐、可复制
- 像素风界面（pixelcn + Pixelarticons + Fusion Pixel 字体），支持亮色 / 暗色模式，面板可拖动

## 使用步骤

1. 安装脚本（[脚本猫](https://docs.scriptcat.org/) 或 Tampermonkey）
2. 打开任意 `bilibili.com` 页面，右下角点击粉色像素按钮打开面板
3. 填写房间 ID，或点击「自动获取」按当前登录账号获取
4. 选择直播分区、填写直播标题
5. 点击「获取推流并开播」；若平台要求人脸验证，会弹出二维码（附轮询倒计时），用 B 站客户端扫码即可
6. 复制「服务器地址」与「推流码」填入 OBS；若返回了 SRT 协议，可点 RTMP/SRT 标签切换
7. 直播期间可点「更新标题 / 更新分区」；结束后点「结束直播」
8. 「账号凭证」标签页可查看并复制 Cookies（默认遮罩）

## 实现说明

- 开播请求使用**直播姬 APP 签名**（`appkey` + `sign`，参数与 [bili-live-hime](https://github.com/Rsplwe/bili-live-hime) 一致），可绕过部分账号的人脸识别门槛
- 直播姬版本号（`version` / `build`）从直播姬版本接口动态获取并缓存 6 小时，取不到时回退到内置版本
- 分区列表缓存 1 天，避免每次打开面板都请求
- 推流码每次开播可能变化，获取后会提示是否与上一次一致
- 界面基于 [pixelcn](https://pixelcn.vercel.app)（nintendo 主题），整个面板挂在 Shadow DOM（`#bili-live-helper-host`）内，样式不污染 bilibili.com 也不被页面样式影响；图标为 Pixelarticons 内联 SVG；字体为 Fusion Pixel 12px
- 长时间无信号时平台会自动关闭直播，属正常行为

## 常见问题

| 现象 | 处理方式 |
| --- | --- |
| 提示无法获取 CSRF 令牌 | 确认已在 `bilibili.com` 登录后再打开面板 |
| 设置标题失败 | 确认当前账号对该直播间有权限（主播本人） |
| 人脸验证超时 | 重新点击「获取推流并开播」，重新扫码 |
| 分区列表加载失败 | 面板上会提示，点击文字重试 |

## 参考项目

- [Rsplwe/bili-live-hime](https://github.com/Rsplwe/bili-live-hime)：签名算法与接口参数
- [SocialSisterYi/bilibili-API-collect](https://github.com/SocialSisterYi/bilibili-API-collect)：接口字段说明
