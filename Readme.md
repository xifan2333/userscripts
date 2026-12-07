# 油猴脚本集

这是一个 Tampermonkey / 脚本猫用户脚本集合，包含各种实用的浏览器自动化脚本。

## 脚本列表

| 名称 | 版本 | 描述 | 使用文档 | 安装地址 |
|------|------|------|----------|----------|
| B站推流码获取工具 | 3.3.2 | 获取 B 站 RTMP/SRT 推流码，支持直播姬签名、标题/分区修改、在线观众与实时弹幕（可回复）、pixelcn 像素风界面 | [使用说明](./docs/bilibili-live-helper.md) | [安装](https://raw.githubusercontent.com/xifan2333/userscripts/main/scripts/bilibili-live-helper.user.js) |

## 安装方法

1. 安装 [脚本猫](https://docs.scriptcat.org/) 浏览器扩展
2. 点击上表中"安装地址"链接
3. 在弹出的页面中点击"安装"按钮

## 贡献

欢迎提交 Issue 和 Pull Request 来改进这些脚本。

## 参考

- [Rsplwe/bili-live-hime](https://github.com/Rsplwe/bili-live-hime)：B 站直播姬 appkey/sign 签名与接口参数
- [bilibili-API-collect 文档镜像](https://sessionhu.github.io/bilibili-API-collect/)：B 站接口字段说明（原仓库已下架）
- [Fusion Pixel Font](https://github.com/TakWolf/fusion-pixel-font)：界面像素字体
- [pixelcn](https://pixelcn.vercel.app)：界面像素风 CSS（Shadow DOM 内加载，不污染页面）
- [Pixelarticons](https://pixelarticons.com)：界面像素图标（24×24 内联 SVG）
- [Dinkie Icons](https://github.com/atelier-anchor/dinkie-icons)（MIT）：浮动按钮上的 B 站像素图标

## 许可证

本项目采用 MIT 许可证。
