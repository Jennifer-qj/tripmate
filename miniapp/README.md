# Tripmate 小程序工程

移动端采用 Vue 3 和 uni-app，与网页共用行程数据模型和云服务。首页可以新建目的地和日期待定的行程，途中可速记、补上自己的视角，返程后按天回顾和导出精选照片及文字。

## 编译

```sh
npm ci
npm run build:mp-weixin
npm run build:h5
```

微信产物位于 `dist/build/mp-weixin`，网页预览位于 `dist/build/h5`。网页预览路径为 `/tripmate/mobile/`。根目录运行 `npm run dev` 后，可用 `http://127.0.0.1:4173/tripmate/mobile/` 预览本机版本。

GitHub Actions 会编译两个平台，并把小程序产物保存为 `tripmate-wechat-miniapp` 构建附件。

## 已实现的页面与组件

- 行程、共享清单、广场、我的四个主页面与中央功能面板。
- 右侧旅行助手抽屉、账本计算、清单查漏、行程草案预览和确认加入。
- 时间线打卡、群聊敲定、路线排序与微信地图入口、AA 记账。
- 随记照片、日记、收藏、足迹、回忆册导出、系统日历提醒。
- AES-GCM 加密票据附件，和网页版使用相同的加密格式。
- 云端邀请码、编辑/只读权限、持久化缓存、离线队列和版本冲突确认。

## 安装到手机

`npm run sync:app` 编译 H5，复制到本地容器并同步 Android 与 iOS 依赖。用 Android Studio 打开 `android/`，或在 macOS 用 Xcode 打开 `ios/App/App.xcodeproj`。项目使用标识 `io.github.jenniferqj.tripmate`，上架时绑定自己的开发者账号与签名。原生真机、签名包和商店流程另行验收。

## 微信账号配置

当前没有正式 AppID，编译产物使用开发者工具的游客模式，不代表已提交微信审核。

游客调试时，如开发者工具提示域名校验失败，可仅在本地调试设置里选择“不校验合法域名”。正式账号发布时应保持域名校验开启并配置合法域名。

拿到 AppID 后运行 `npm run configure:wechat -- wx你的AppID`，然后重新编译。该命令仅写入公开 AppID。AppSecret 必须配置在服务端环境变量中。

微信后台的 request 合法域名需包含 `https://tripmate-jennifer-live.eupqzrnctdgj.chatgpt.site`。定位按用户点击申请，并在微信后台补齐隐私声明。

服务端同时提供昵称身份和微信 code2Session 登录。微信 AppID、AppSecret 未配置时，界面显示昵称加入，微信登录保持待配置状态。文字审核支持微信和 OpenAI 服务；选择提供商并配置完成后才会调用真实接口。

AI 与截图解析同样等待服务端模型密钥。当前行程工具有独立的计算与草案逻辑，不依赖模型服务。

微信设备上的文件、日历、定位及登录，仍需在配置 AppID 后进行真机验收。本轮编译和 H5 预览不能替代微信真机测试。

官方工程说明见 https://uniapp.dcloud.net.cn/quickstart-cli.html 。
